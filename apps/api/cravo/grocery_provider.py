import os
import re
from datetime import datetime, timedelta
from decimal import Decimal
from threading import Lock

import httpx
from fastapi import HTTPException

from . import config
from .config import PRODUCTION
from .discovery import cached, reserve, valid_url
from .models import now

credit_lock = Lock()

RETAILERS = {
    "blinkit": ("Blinkit", {"blinkit.com", "www.blinkit.com"}),
    "zepto": ("Zepto", {"zepto.com", "www.zepto.com", "zeptonow.com", "www.zeptonow.com"}),
    "instamart": ("Swiggy Instamart", {"www.swiggy.com", "swiggy.com"}),
    "bigbasket": ("BigBasket", {"www.bigbasket.com", "bigbasket.com"}),
    "flipkart_minutes": ("Flipkart Minutes", {"flipkart.com", "www.flipkart.com"}),
    "flipkart": ("Flipkart Minutes", {"flipkart.com", "www.flipkart.com"}),
    "jiomart": ("JioMart", {"www.jiomart.com", "jiomart.com"}),
    "dmart": ("DMart", {"www.dmart.in", "dmart.in"}),
}


def pack_size(pack):
    value = str(pack).rsplit(":", 1)[-1].casefold().strip()
    value = re.sub(r"^1\s+pack\s*\(([^()]*)\)$", r"\1", value)
    suffix = re.fullmatch(r"(.+?)\s*[x×]\s*(\d{1,2})", value)
    if suffix:
        value = f"{suffix[2]} x {suffix[1]}"
    match = re.fullmatch(
        r"(?:(\d{1,2})\s*[x×]\s*)?(\d{1,5}(?:\.\d{1,3})?)\s*(kg|g|gm|gms|grams?|l|ltr|litres?|ml|pcs?|pieces?|eggs|count)",
        value,
    )
    if match:
        fragment = match[3]
        total = (
            int(match[1] or "1")
            * Decimal(match[2])
            * (1000 if fragment in {"kg", "l", "ltr", "litre", "litres"} else 1)
        )
        if total == int(total) and 1 <= total <= 50_000:
            unit = (
                "g"
                if fragment.startswith(("g", "kg"))
                else "ml"
                if fragment.startswith(("l", "ml"))
                else "each"
            )
            return int(total), unit
    return None, None


def grams(pack):
    amount, unit = pack_size(pack)
    return amount if unit == "g" else None


def product_url(retailer, row, title):
    direct = valid_url(row.get("url"), RETAILERS[retailer][1])
    if direct:
        return direct
    sku, slug = row.get("retailerSku"), row.get("url")
    if retailer == "jiomart" and isinstance(slug, str) and re.fullmatch(r"[a-z0-9-]{1,180}", slug):
        return f"https://www.jiomart.com/product/{slug}"
    if not isinstance(sku, str):
        return None
    if re.fullmatch(r"[0-9]{1,14}", sku):
        if retailer == "blinkit":
            return f"https://blinkit.com/prn/product/prid/{sku}"
        if retailer == "bigbasket":
            return f"https://www.bigbasket.com/pd/{sku}/"
    if retailer == "zepto" and re.fullmatch(r"[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}", sku):
        name = re.sub(r"[^a-z0-9]+", "-", title.lower()).strip("-")[:140] or "product"
        return f"https://www.zepto.com/pn/{name}/pvid/{sku}"
    if retailer == "instamart" and re.fullmatch(r"[A-Z0-9]{10}", sku):
        return f"https://www.swiggy.com/instamart/item/{sku}"
    return None


def normalize_listing(row, pincode, instant):
    if not isinstance(row, dict) or not isinstance(row.get("retailer"), str):
        return None
    retailer = RETAILERS.get(row["retailer"])
    latest = row.get("latest")
    if not retailer or not isinstance(latest, dict) or latest.get("pincode") != pincode:
        return None
    title = row.get("title")
    if not isinstance(title, str) or not title.strip():
        return None
    try:
        observed = datetime.fromisoformat(latest.get("observedAt") or "")
        if not observed.tzinfo or observed > instant + timedelta(minutes=2):
            return None
    except (ValueError, TypeError):
        return None
    pack = row.get("packSizeRaw")
    quantity, unit = pack_size(pack)
    weight = quantity if unit == "g" else None
    price = latest.get("priceMinor")
    if type(price) is not int or not (0 < price <= 10_000_000) or latest.get("currency") != "INR":
        price = None
    images = [row.get("imageUrl")]
    if isinstance(row.get("images"), list):
        images.extend(item.get("url") for item in row["images"] if isinstance(item, dict))
    if isinstance(row.get("imageUrls"), list):
        images.extend(row["imageUrls"])
    if row["retailer"] == "zepto":
        images = [
            "https://cdn.zeptonow.com/production/" + url
            if isinstance(url, str) and re.fullmatch(r"cms/[a-zA-Z0-9_/.-]{1,200}", url)
            else url
            for url in images
        ]
    image = next(
        (
            url
            for url in images
            if isinstance(url, str) and url.startswith("https://") and len(url) <= 500
        ),
        None,
    )
    return dict(
        id=str(row.get("id", ""))[:80],
        title=title.strip()[:180],
        vendor=retailer[0],
        pack=str(pack or "")[:50],
        grams=weight,
        pack_quantity=quantity,
        pack_unit=unit,
        brand=str(row.get("brand") or "")[:100],
        product_id=str(row.get("productId") or "")[:80],
        mrp=latest.get("mrpMinor")
        if type(latest.get("mrpMinor")) is int and (price or 0) <= latest["mrpMinor"] <= 10_000_000
        else None,
        price=price,
        pincode=pincode,
        paise_per_kg=(price * 1000 + weight - 1) // weight if weight and price is not None else None,
        available=latest.get("inStock") if type(latest.get("inStock")) is bool else None,
        observed_at=observed.isoformat(),
        fresh=instant - observed <= timedelta(hours=24),
        source="Rewalto shelf observation",
        image=image,
        url=product_url(row["retailer"], row, title),
    )


def provider_key():
    key = os.getenv("REWALTO_API_KEY")
    return key if not PRODUCTION or os.getenv("REWALTO_PUBLIC_USE_CONFIRMED") == "1" else None


def postal_directory(city):
    if config.OFFLINE:
        return []
    key = provider_key()
    if not key:
        return []

    def lookup():
        reserve("rewalto-postal-directory", 24)
        try:
            response = httpx.get(
                "https://api.rewalto.com/v1/data/locations",
                params={"q": city, "limit": 200},
                headers={"Authorization": "Bearer " + key},
                timeout=4,
            )
            response.raise_for_status()
            rows = response.json()["data"]
            if isinstance(rows, list):
                return rows
        except (httpx.HTTPError, ImportError, ValueError, KeyError, TypeError):
            pass
        raise HTTPException(503, "The postal directory is temporarily unavailable.")

    # shortcut: use the first 200 city rows, add paging when supported cities exceed this coverage.
    return cached(("rewalto-postal-directory", city), lookup, 86_400)


def search_packs(query, pincode, *, retailer=None):
    if config.OFFLINE:
        raise HTTPException(503, "Offline mode: only stored price references are available.")
    key = provider_key()
    if not key:
        message = (
            "Live shelf observations are not enabled for public use. Check dated price references or retailer links."
            if PRODUCTION and os.getenv("REWALTO_PUBLIC_USE_CONFIRMED") != "1"
            else "Online pack lookup is unavailable for this deployment."
        )
        raise HTTPException(503, message)
    if not re.fullmatch(r"[1-9][0-9]{5}", pincode):
        raise HTTPException(422, "Set a six-digit pincode in Settings first.")

    def lookup():
        headers = {"Authorization": "Bearer " + key}
        params = {"q": query, "pincode": pincode, "include": "latest", "mode": "words", "limit": 10}
        if retailer:
            params["retailer"] = retailer
        try:
            with credit_lock:
                reserve("rewalto", 24)
                balance = httpx.get(
                    "https://api.rewalto.com/v1/credits/balance", headers=headers, timeout=3
                )
                balance.raise_for_status()
                credits = balance.json()
                if "data" in credits:
                    credits = credits["data"]
                free, paid = credits["free"], credits["paid"]
                if (
                    credits["unlimited"] is not False
                    or type(free["remaining"]) is not int
                    or free["remaining"] < 1
                    or type(paid["available"]) is not int
                    or paid["available"] != 0
                    or type(paid["held"]) is not int
                    or paid["held"] != 0
                ):
                    raise HTTPException(503, "Free-only grocery lookup is unavailable for this account.")
                response = httpx.get(
                    "https://api.rewalto.com/v1/data/listings/search",
                    params=params,
                    headers=headers,
                    timeout=4,
                )
            if response.status_code in {401, 402, 403}:
                raise HTTPException(503, "Rewalto access or credits are unavailable.")
            if response.status_code == 429:
                raise HTTPException(503, "Rewalto is rate limited. Retry later.")
            response.raise_for_status()
            rows = response.json()["data"]
            if not isinstance(rows, list):
                raise ValueError("Invalid listing records")
        except (httpx.HTTPError, ImportError, ValueError, AttributeError, KeyError, TypeError):
            raise HTTPException(503, "Online pack lookup is temporarily unavailable.") from None
        current = now()
        return [
            offer
            for row in rows[:10]
            if isinstance(row, dict)
            and (not retailer or row.get("retailer") == retailer)
            and (offer := normalize_listing(row, pincode, current))
        ]

    return cached(("rewalto", pincode, query.casefold(), retailer), lookup, 900)
