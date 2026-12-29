"""Advisory prices from public storefronts, without customer sessions or checkout."""

import json
import os
import re
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from decimal import Decimal, InvalidOperation
from pathlib import Path
from urllib.parse import quote, urlencode, urlsplit
from urllib.robotparser import RobotFileParser

import httpx
from fastapi import HTTPException

from . import config, discovery, food_graph, grocery_provider, location
from .config import PRODUCTION, today
from .models import now

SOURCES = json.loads(Path(__file__).with_name("data").joinpath("public-prices.json").read_text())
HOSTS = {"blinkit.com", "bbnow.bigbasket.com", "magicpin.in"}
PHOTO_HOSTS = {"cdn.grofers.com", "cdn.zeptonow.com", "www.bbassets.com"}
AGENT = {"User-Agent": "Cravo/0.8 (public price comparison)"}
NEXT = re.compile(r'<script[^>]*id="__NEXT_DATA__"[^>]*>(.*?)</script>', re.S)
LD = re.compile(r'<script[^>]*type="application/ld\+json"[^>]*>(.*?)</script>', re.S)
MAGICPIN_VENUE = r"/Restaurant/[A-Za-z0-9-]+/store/[A-Za-z0-9]+"
MAX_BYTES = 2_000_000


def web_page(url):
    if config.OFFLINE:
        return None
    host = urlsplit(url).netloc
    if not discovery.valid_url(url, HOSTS):
        return None

    def robots():
        parser = RobotFileParser()
        try:
            response = httpx.get(f"https://{host}/robots.txt", headers=AGENT, timeout=3)
            # RFC 9309 permits public page reads when robots.txt itself is unavailable.
            if response.status_code in (401, 403):
                return False
            if response.status_code in (404, 410):
                parser.parse([])
            else:
                response.raise_for_status()
                parser.parse(response.text.splitlines())
        except (httpx.HTTPError, ImportError):
            return False
        return parser

    def load():
        policy = discovery.cached(("retailer-robots", host), robots, 86_400)
        if not policy or not policy.can_fetch("Cravo", url):
            return None
        discovery.reserve("public-price-pages", 90)
        try:
            target = url
            for _ in range(2):
                with httpx.stream("GET", target, headers=AGENT, timeout=5) as response:
                    if host == "bbnow.bigbasket.com" and response.status_code == 308:
                        path = response.headers.get("location", "")
                        expected = re.escape(urlsplit(url).path) + r"[a-z0-9-]+/"
                        if re.fullmatch(expected, path) and policy.can_fetch(
                            "Cravo", f"https://{host}{path}"
                        ):
                            target = f"https://{host}{path}"
                            continue
                        return None
                    content_type = response.headers.get("content-type", "")
                    if response.status_code != 200 or (content_type and "text/html" not in content_type):
                        return None
                    data = bytearray()
                    for chunk in response.iter_bytes():
                        data.extend(chunk)
                        if len(data) > MAX_BYTES:
                            return None
                    return data.decode(response.encoding or "utf-8", errors="replace"), now().isoformat()
        except (httpx.HTTPError, ImportError, UnicodeError):
            return None

    try:
        return discovery.cached(("public-price-page", url), load, 1800)
    except HTTPException:
        return None


def paise(value):
    if type(value) not in (str, int, float) or len(str(value)) > 16:
        return None
    try:
        amount = Decimal(str(value)) * 100
        if 0 < amount <= 10_000_000 and amount == int(amount):
            return int(amount)
    except (InvalidOperation, ValueError, OverflowError):
        pass
    return None


def next_props(markup):
    match = NEXT.search(markup)
    return json.loads(match[1])["props"]["pageProps"] if match else {}


def product_price(source, markup):
    if source["vendor"] == "Blinkit":
        for text in LD.findall(markup):
            row = json.loads(text)
            if (
                isinstance(row, dict)
                and row.get("@type") == "Product"
                and str(row.get("sku")) == source["sku"]
            ):
                offer = row.get("offers") or {}
                if offer.get("priceCurrency") == "INR":
                    return paise(offer.get("price")), row.get("image")
    if source["vendor"] == "BigBasket":
        products = next_props(markup).get("productDetails", {}).get("children", [])
        for row in products:
            if str(row.get("id")) == source["sku"] and row.get("w", "").replace(" ", "") == source[
                "pack"
            ].replace(" ", ""):
                price = row["pricing"]["discount"]["prim_price"]["sp"]
                image = next(iter(row.get("images", [])), {}).get("m")
                return paise(price), image
    return None, None


def matches(query, title):
    aliases = {
        "biriyani": "biryani",
        "briyani": "biryani",
        "paneeer": "paneer",
        "dahi": "curd",
        "tomatoes": "tomato",
        "onions": "onion",
        "potatoes": "potato",
        "bananas": "banana",
        "apples": "apple",
        "eggs": "egg",
        "alu": "aloo",
        "aloo": "aloo",
        "parantha": "paratha",
        "parotha": "paratha",
        "parota": "paratha",
    }

    def tokens(text):
        return {aliases.get(word, word) for word in food_graph.words(text).split()}

    terms = tokens(query)
    return bool(terms) and terms <= tokens(title)


def catalog_sources(term, size, unit, acceptable):
    if config.OFFLINE:
        return []
    # Public catalogue access is not a grant to redistribute its data.
    # A deployment must explicitly confirm provider permission first.
    if PRODUCTION and os.getenv("REWALTO_PUBLIC_USE_CONFIRMED") != "1":
        return []

    def lookup():
        discovery.reserve("rewalto-public-catalog", 60)
        base = "https://api.rewalto.com/v1/prices"
        products = discovery.get_json(base + "/search", {"q": term})["data"]["products"]
        sources = []
        for product in products[:20]:
            title, pack, slug = product["name"], product.get("packSize"), product["slug"]
            if not pack or not matches(term, title) or not acceptable(term, title):
                continue
            if size and unit and grocery_provider.pack_size(pack) != (size, unit):
                continue
            if not re.fullmatch(r"[a-z0-9-]{9,200}", slug):
                continue
            if not {"blinkit", "bigbasket"}.intersection(product.get("retailers", [])):
                continue
            discovery.reserve("rewalto-public-catalog", 60)
            detail = discovery.get_json(base + "/products/" + slug, {})["data"]
            for retailer, vendor, path in (
                ("blinkit", "Blinkit", "https://blinkit.com/prn/product/prid/"),
                ("bigbasket", "BigBasket", "https://bbnow.bigbasket.com/pd/"),
            ):
                sku = next(
                    (
                        row.get("retailerSku")
                        for row in detail["offers"]
                        if row["retailer"] == retailer
                        and re.fullmatch(r"\d{1,14}", str(row.get("retailerSku")))
                    ),
                    None,
                )
                if sku:
                    sources.append(
                        {
                            "vendor": vendor,
                            "title": title,
                            "pack": pack,
                            "sku": str(sku),
                            "url": path + str(sku) + ("/" if retailer == "bigbasket" else ""),
                        }
                    )
            if len(sources) >= 6:
                break
        return sources[:6]

    # shortcut: look up one catalog product, extend when there is a paginated storefront search.
    try:
        return discovery.cached(("public-pack-catalog", term, size, unit), lookup, 3600)
    except (HTTPException, ValueError, KeyError, AttributeError, TypeError):
        return []


def snapshot_source(source):
    """Keep a dated public reference when live data disappears; never refresh its expiry."""
    if source.get("checked_at") and source["checked_at"][:10] > today().isoformat():
        return None
    if config.OFFLINE or source.get("historical_reference") is True:
        return "historical"
    expiry = source.get("expires")
    if not expiry:
        return None
    return "indexed" if today().isoformat() <= expiry else "historical"


def grocery_rows(query, selected, acceptable, ingredient_id=None):
    term = food_graph.words(food_graph.UNIT.sub(" ", query))
    term = {
        "whole wheat flour": "atta",
        "wheat flour": "atta",
        "raw potato": "potato",
        "potatoes": "potato",
    }.get(term, term)
    size, unit = food_graph.weight(query)
    ingredient_keys = {
        key
        for key, aliases in food_graph.ALIASES.items()
        if term == food_graph.words(key) or term in aliases
    }
    if ingredient_id:
        ingredient_keys = {ingredient_id}
    sources = []
    for source in SOURCES["groceries"]:
        title, pack = source["title"], source["pack"]
        if source.get("city") and source["city"] != selected["city"]:
            continue
        tagged_match = len(ingredient_keys) == 1 and source.get("ingredient_id") in ingredient_keys
        if (not tagged_match and not matches(term, title)) or not acceptable(term, title):
            continue
        if size and unit and (size, unit) != grocery_provider.pack_size(pack):
            # An explicitly variable-weight pack is only comparable as a range.
            if not (unit == "g" and source.get("min_grams", 0) <= size <= source.get("max_grams", 0)):
                continue
        sources.append(source)
    if not config.OFFLINE and len({source["vendor"] for source in sources}) < 2 and len(term) >= 2:
        # One known retailer should not stop an authorised catalogue lookup for
        # additional matching retailers. Keep saved pack evidence alongside the new results.
        discovered = catalog_sources(term, size, unit, acceptable)
        if not discovered and not sources and ingredient_id:
            aliases = food_graph.ALIASES.get(ingredient_id, ())
            alternative = next((alias for alias in aliases if alias != term), None)
            if alternative:
                discovered = catalog_sources(alternative, size, unit, acceptable)
        known_urls = {source["url"] for source in sources}
        sources.extend(source for source in discovered if source["url"] not in known_urls)
    rows = []
    for source in sources:
        title, pack = source["title"], source["pack"]
        quantity, pack_unit = grocery_provider.pack_size(pack)
        url, near_pin = source["url"], ""
        if (
            not config.OFFLINE
            and source["vendor"] == "Blinkit"
            and source.get("sku")
            and selected["pincode"]
        ):
            # The delivery post office is a better proxy than the polygon centre for a large PIN.
            centre = next(
                (
                    row
                    for row in location.postal_areas(selected["city"])
                    if row["pincode"] == selected["pincode"]
                ),
                None,
            )
            lat, lon, scope = (
                (round(centre["lat"], 3), round(centre["lon"], 3), "postal area")
                if centre
                else location.map_centre({**selected, "point": None})
            )
            if scope == "postal area":
                url += "?" + urlencode({"lat": lat, "lon": lon})
                near_pin = selected["pincode"]
        page = web_page(url) if source.get("sku") and not config.OFFLINE else None
        price, photo = None, None
        if page:
            try:
                price, photo = product_price(source, page[0])
            except (ValueError, KeyError, AttributeError, TypeError):
                pass
        if price:
            checked, evidence = page[1], "web"
        elif source.get("price") and snapshot_source(source):
            price, checked, evidence = (
                source["price"],
                source.get("checked_at", ""),
                snapshot_source(source),
            )
            url, near_pin = source["url"], ""
        else:
            continue
        rows.append(
            {
                "id": "web:" + source["vendor"] + ":" + source.get("sku", title + ":" + pack),
                "title": title,
                "vendor": source["vendor"],
                "price": price,
                "pack": pack,
                "pack_quantity": quantity,
                "pack_unit": pack_unit,
                "min_grams": source.get("min_grams"),
                "max_grams": source.get("max_grams"),
                "city": source.get("city"),
                "url": url,
                "image": discovery.valid_url(photo, PHOTO_HOSTS),
                "source": evidence,
                "near_pin": near_pin,
                "checked_at": checked,
                "expires": source.get("expires") if evidence != "web" else None,
            }
        )
    return rows


def magicpin_menu(page):
    markup, checked = page
    props = next_props(markup)
    venue = props["merchantData"]
    categories = list(reversed(props["deliveryData"]["catalog"]["categories"]))
    rows = {}
    while categories:
        category = categories.pop()
        categories.extend(reversed(category.get("sub_categories", [])))
        for item in category.get("items", []):
            price = paise(item.get("display_price"))
            if (
                price
                and not item.get("disabled")
                and item.get("in_stock") is not False
                and item.get("name")
                and item.get("id")
            ):
                rows[item["id"]] = {
                    "title": re.sub(r"\bpaneeer\b", "Paneer", str(item["name"]), flags=re.I)[:160],
                    "price": price,
                    "area": str(venue["locality"])[:80],
                    "restaurant": str(venue["name"])[:120],
                    "checked_at": checked,
                    "source": "web",
                    "vendor": "Magicpin",
                }
    return list(rows.values())


def local_menus(selected, known):
    if config.OFFLINE:
        return []
    city = "Bangalore" if selected["city"] == "Bengaluru" else selected["city"]
    area = menu_area(selected, known)
    if not area:
        return []
    place = "/" + quote(city, safe="") + "/" + quote(area.strip().replace(" ", "-"), safe="")
    root = "https://magicpin.in"
    directory = web_page(root + "/india" + place + "/Restaurant/")
    if not directory:
        return []
    paths = re.findall(re.escape(place) + MAGICPIN_VENUE + r'(?=[/"?])', directory[0], re.I)
    paths = [path for path in paths if not re.search(r"falt(?:h)?u-dhaba", path, re.I)]
    urls = (root + path + "/delivery" for path in dict.fromkeys(paths))
    known_urls = {menu["url"] for menu in known}
    # Keep discovery bounded and cover distinct nearby venues, not one default restaurant.
    return [url for url in urls if url not in known_urls][:4]


def menu_area(selected, known):
    area = selected["area"]
    normalized = food_graph.words(area).replace(" ", "")
    if selected["city"] == "Bengaluru" and (
        selected["pincode"] == "560094" or normalized in {"nagashettyhalli", "sanjaynagar"}
    ):
        return "Sanjay Nagar"
    if selected["city"] == "Bengaluru":
        if (
            normalized
            in {
                "rrnagar",
                "rajarajeshwarinagar",
                "rajarajeshwarinagara",
                "rajarajeshwaranagar",
                "mylasandra",
                "bemllayout",
            }
            or selected["pincode"] == "560098"
        ):
            return "Rajarajeshwari Nagar"
        if normalized in {"kengerisatellitetown", "kengerisatellite"} or selected["pincode"] == "560060":
            return (
                "Kengeri Satellite Town"
                if normalized in {"kengerisatellitetown", "kengerisatellite"}
                else "Kengeri"
            )
    return area or next(
        (menu["area"] for menu in known if menu.get("pincode") == selected["pincode"]), ""
    )


def excluded_venue(name):
    return bool(re.search(r"\bfalt(?:h)?u dhaba\b", food_graph.words(name or "")))


def food_rows(query, selected, cap=None):
    if not query.strip():
        return []
    rows = []
    known = [
        menu
        for menu in SOURCES["menus"]
        if menu["city"] == selected["city"]
        and not menu.get("exclude_default")
        and not excluded_venue(menu.get("restaurant"))
    ]
    area = menu_area(selected, known).casefold()
    if area == "sanjay nagar":
        known = [
            menu
            for menu in known
            if "sanjay nagar" in menu["area"].casefold() or menu["vendor"] == "Restaurant websites"
        ]
    elif selected["city"] == "Bengaluru" and selected["pincode"] in {"560059", "560060", "560098"}:
        known = [menu for menu in known if "sanjay nagar" not in menu["area"].casefold()]

    # The public menu directory remains useful for arbitrary dish searches, but avoid
    # fetching a directory on every repeat query if several nearby dated references exist.
    def has_dish(menu):
        return any(
            matches(query, item["title"]) or matches(query, menu.get("restaurant", ""))
            for item in menu.get("items", [])
        )

    magic = [menu for menu in known if menu["vendor"] == "Magicpin"]
    matched = [menu for menu in magic if has_dish(menu) and snapshot_source(menu)]
    discovered = [] if config.OFFLINE or len(matched) >= 3 else local_menus(selected, known)
    menus = known + [{"vendor": "Magicpin", "url": url} for url in discovered]
    # Fetch public menus in a bounded parallel batch, reusing the per-page cache.
    # Query-relevant references come first; unknown menus can fill discovery gaps.
    refresh = (
        []
        if config.OFFLINE
        else list(
            dict.fromkeys(
                menu["url"]
                for menu in matched
                + [menu for menu in magic if not menu.get("items")]
                + [{"url": url} for url in discovered]
                + magic
            )
        )[:6]
    )

    def refresh_menu(url):
        page = web_page(url)
        if page:
            try:
                return [{**row, "url": url, "delivery_verified": False} for row in magicpin_menu(page)]
            except (ValueError, KeyError, AttributeError, TypeError):
                pass
        return None

    live = {}
    if refresh:
        with ThreadPoolExecutor(max_workers=4) as pool:
            live = dict(zip(refresh, pool.map(refresh_menu, refresh)))
    for menu in menus:
        if menu["url"] in live and live[menu["url"]] is not None:
            rows.extend(live[menu["url"]])
            continue
        if source := snapshot_source(menu):
            # A restaurant-owned indicative menu is a citywide reference,
            # never a pincode-specific delivery or checkout availability claim.
            menu_area_label = menu["area"]
            if menu["vendor"] == "Restaurant websites":
                if menu.get("pincode"):
                    menu_area_label += " · " + menu["pincode"]
                menu_area_label += " · " + menu.get("menu_scope", "Citywide menu reference")
            rows.extend(
                {
                    **item,
                    "restaurant": menu["restaurant"],
                    "area": menu_area_label,
                    "source": source,
                    "delivery_verified": False,
                    "source_pincode": menu.get("pincode"),
                    "vendor": menu["vendor"],
                    "url": menu["url"],
                    "checked_at": menu.get("checked_at", ""),
                    "expires": menu.get("expires"),
                }
                for item in menu["items"]
            )
    seen = set()
    results = []
    for row in rows:
        key = (row["vendor"], row["restaurant"], row["title"].casefold())
        if (
            key not in seen
            and not excluded_venue(row["restaurant"])
            and (cap is None or row["price"] <= cap)
            and (matches(query, row["title"]) or matches(query, row["restaurant"]))
        ):
            seen.add(key)
            results.append(row)
    limited = []
    counts = Counter()
    for row in sorted(
        results,
        key=lambda row: (
            row["source"] == "historical",
            (
                area not in row["area"].casefold()
                and not (
                    selected["pincode"] in {"560059", "560060", "560098"}
                    and "rr nagar" in row["area"].casefold()
                )
            ),
            row["price"],
        ),
    ):
        if counts[(row["vendor"], row["restaurant"])] < 6 and len(limited) < 40:
            limited.append(row)
            counts[(row["vendor"], row["restaurant"])] += 1
    return sorted(limited, key=lambda row: (row["source"] == "historical", row["price"]))
