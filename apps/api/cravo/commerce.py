"""Direct shopping flows over the same observations used by recipe comparisons."""

import re
from datetime import datetime, timedelta
from decimal import Decimal
from typing import Annotated, Literal

from fastapi import APIRouter, HTTPException, Query, Request
from pydantic import Field, StringConstraints
from sqlalchemy import func, or_, select

from . import (
    acquisition,
    config,
    food_graph,
    grocery_provider,
    location,
    market_prices,
    public_prices,
    swiggy,
)
from .auth import DB, Account
from .config import today
from .models import Ingredient, Recipe, RetailObservation, ShopQuote, now
from .recommend import PRICE_LIFETIME, regional_prices
from .schemas import Input

router = APIRouter(prefix="/food/commerce", tags=["Compare prices"])
Search = Annotated[str, Query(min_length=2, max_length=80)]
Reference = Annotated[str, StringConstraints(min_length=1, max_length=80)]
Amount = Annotated[int, Field(strict=True, ge=1, le=50_000)]


class BasketLine(Input):
    offers: list[Reference] = Field(min_length=1, max_length=10)
    required: Amount


class BasketRequest(Input):
    lines: list[BasketLine] = Field(min_length=1, max_length=8)


def search_term(q):
    term = food_graph.words(food_graph.UNIT.sub(" ", q))
    if len(term) < 2:
        raise HTTPException(422, "Enter a product or ingredient name.")
    return term


# shortcut: title checks supplement provider matching until a reliable food taxonomy is available.
NON_GROCERY = re.compile(
    r"\b(?:dog food|cat food|dog wet food|cat wet food|face wash|facial kit|face mask|"
    r"sheet mask|lip mask|lip tint|water tint|detan|makeup|dandruff|hairfall|lice comb|"
    r"compact powder|microwave oven|auto cook menus|body milk|cleansing milk|skin toner|"
    r"niacinamide|skin care|skincare|face serum|face cream|sunscreen|make up|lip balm)\b"
)
INGREDIENT_EXCLUSIONS = {
    "milk": r"\b(?:milk cake|milk peda|milk powder|milk solids|milk chocolate|condensed milk|milkmaid|"
    r"milkshakes?|milk shakes?|milk biscuits?|milk bread|ice cream|body cream|face cream|"
    r"moisturi[sz]ing cream|cookies?|soap|conditioner|lotion)\b",
    "paneer": r"\b(?:tikka|paratha|roll|gravy|ready|wrap|pickle|pizza|palak|matar|noodles|samosa)\b",
    "atta": r"\b(?:cookies?|biscuits?|noodles|pasta|crackers)\b",
    "curd": r"\b(?:ghee|sweet|shrikh?and|dips?|seasoning)\b",
    "tomato": r"\b(?:puree|paste|soup|ketchup|sauces?|dried|powder|chips|rings|makhana|flavour)\b",
    "onion": r"\b(?:powder|paste|dried|fried|flakes|rings|sauces?|ketchup|chips|mix|makhana)\b",
    "potato": r"\b(?:chips|fries|starch|mash|powder|sweet|wedges|snack)\b",
    "banana": r"\b(?:leaves|leaf|cookies?|chips|puffs|flour|powder|cereal|bread)\b",
    "apple": r"\b(?:custard apple|apple ber|pineapple|juice|vinegar|puree|jam|dried|chips|cider|maida|besan|cables?|iphone|ipad|airpods?|charger|watch)\b",
    "egg": r"\b(?:egg curry|egg roll|egg noodles|egg masala|egg sandwich|egg powder|eggless|mayonnaise|cake|biscuit|chocolate)\b",
    "rice": r"\b(?:poha|puffed|flour|flakes|cooked|mix|idli|vermicelli|ready to eat)\b",
}


def singular_ingredient(term):
    return {"tomatoes": "tomato", "onions": "onion", "potatoes": "potato", "bananas": "banana", "apples": "apple", "eggs": "egg"}.get(
        term, term
    )


def grocery_match(term, title):
    cleaned = food_graph.words(title)
    if food_graph.NONFOOD.search(cleaned) or NON_GROCERY.search(cleaned):
        return False
    return not re.search(INGREDIENT_EXCLUSIONS.get(singular_ingredient(term), r"(?!)"), cleaned)


def observed_row(row):
    quantity, unit = grocery_provider.pack_size(row.get("pack"))
    return {
        "pack_quantity": quantity,
        "pack_unit": unit,
        **row,
        "fresh": not config.OFFLINE
        and acquisition.aware(now()) - acquisition.aware(datetime.fromisoformat(row["observed_at"]))
        <= timedelta(days=1),
    }


def priced_groceries(term, rows):
    terms = set(singular_ingredient(word) for word in term.split())
    return [
        row
        for row in rows
        if row.get("price") is not None
        and grocery_match(term, row["title"])
        and terms
        <= {
            singular_ingredient(word)
            for word in food_graph.words(row["title"] + " " + (row.get("brand") or "")).split()
        }
    ]


def saved_groceries(db, term, pins):
    if not pins or (grocery_provider.PRODUCTION and not grocery_provider.provider_key()):
        return {}
    records = db.scalars(
        select(RetailObservation)
        .where(
            RetailObservation.provider == "rewalto",
            RetailObservation.pincode.in_(pins),
            RetailObservation.observed_at >= now() - timedelta(days=60),
        )
        .order_by(RetailObservation.observed_at.desc())
        .limit(480)
    )
    seen, results = set(), {}
    for record in records:
        key = (record.pincode, record.listing)
        if key not in seen:
            seen.add(key)
            if priced_groceries(term, [record.attributes]):
                results.setdefault(record.pincode, []).append(observed_row(record.attributes))
    return results


def retailer_prices(term, pin, retailer):
    if not retailer:
        return grocery_provider.search_packs(term, pin)
    rows = grocery_provider.search_packs(term, pin, retailer=retailer)
    if term == "milk" and rows and not priced_groceries(term, rows):
        # A retailer's broad milk search can fill the first page with cosmetics.
        for narrower in ("toned milk", "cow milk"):
            try:
                alternatives = grocery_provider.search_packs(narrower, pin, retailer=retailer)
            except HTTPException:
                break
            if priced_groceries(term, alternatives):
                return alternatives
    return rows


def nearby_groceries(db, term, selected, live, retailer=None):
    areas = location.postal_areas(selected["city"])
    origin = selected["point"] or next(
        (row for row in areas if row["pincode"] == selected["pincode"]), None
    )
    if not origin or not areas:
        return None
    candidates = sorted(
        (
            {
                **row,
                "distance_km": location.distance(origin["lat"], origin["lon"], row["lat"], row["lon"]),
            }
            for row in areas
            if row["pincode"] != selected["pincode"]
        ),
        key=lambda row: (row["distance_km"], row["pincode"]),
    )
    candidates = [row for row in candidates if row["distance_km"] <= 20]
    saved = saved_groceries(db, term, [row["pincode"] for row in candidates])
    if retailer:
        vendor = grocery_provider.RETAILERS[retailer][0]
        saved = {
            pin: kept
            for pin, rows in saved.items()
            if (kept := [row for row in rows if row["vendor"] == vendor])
        }
    if live:
        covered = [
            row
            for row in candidates
            if (retailer in row.get("retailer_keys", []) if retailer else row["retailers"])
        ]
        # shortcut: probe three pins, expand if the provider supports batched reads.
        close = covered[:1] + sorted(covered[1:], key=lambda row: row["retailers"] < 3)[:1]
        broad = sorted((row for row in covered if row not in close), key=lambda row: -row["retailers"])
        shortlist = {row["pincode"] for row in (covered[:2] if retailer else close + broad[:1])}
        for row in candidates:
            pin = row["pincode"]
            if pin in shortlist:
                try:
                    raw = retailer_prices(term, pin, retailer)
                except HTTPException:
                    pass
                else:
                    offers = priced_groceries(term, raw)
                    if offers:
                        saved[pin] = food_graph.remember_retail(db, offers, pin)
                        if retailer and any(offer["fresh"] for offer in offers):
                            break
    priced = [row for row in candidates if row["pincode"] in saved]
    if priced:
        closest = next(
            (row for row in priced if any(offer["fresh"] for offer in saved[row["pincode"]])),
            priced[0],
        )
        rows, vendors = [], set()
        for area in [closest, *(row for row in priced if row is not closest)]:
            offers = [offer for offer in saved[area["pincode"]] if offer["vendor"] not in vendors]
            rows.extend(
                {**offer, "area": area["area"], "distance_km": area["distance_km"]} for offer in offers
            )
            vendors.update(offer["vendor"] for offer in offers)
        return {
            "pincode": closest["pincode"],
            "area": closest["area"],
            "distance_km": closest["distance_km"],
            "items": rows,
        }
    return None


def grocery_ingredient(db, term):
    """Resolve exact canonical catalogue names/IDs and unambiguous aliases only."""
    ingredient, _ = food_graph.ingredient_match(db, term)
    if ingredient:
        return ingredient
    clean = food_graph.words(term)
    exact, simple = [], []
    for key, name in db.execute(select(Ingredient.id, Ingredient.name)):
        if clean in {food_graph.words(key), food_graph.words(name)}:
            exact.append(key)
        elif clean == food_graph.words(name.split(" (", 1)[0]):
            simple.append(key)
    candidates = exact or simple
    return db.get(Ingredient, candidates[0]) if len(candidates) == 1 else None


def ingredient_estimate(db, city, term, ingredient=None):
    """Use the same dated planning model as recipe costs, never retailer quotes."""
    ingredient = ingredient or grocery_ingredient(db, term)
    if not ingredient:
        return None
    day = today()
    price = regional_prices(db, city, day, [ingredient.id]).get(ingredient.id)
    if not price or (day - price.observed_on).days > PRICE_LIFETIME:
        return None
    return {
        "ingredient": ingredient.name,
        "ingredient_id": ingredient.id,
        "city": price.city,
        "date": price.observed_on.isoformat(),
        "paise_per_kg": price.paise_per_kg,
        "source": price.source,
        "modelled": "sample" in price.source.casefold(),
    }


@router.get("/groceries")
def groceries(
    db: DB,
    user: Account,
    q: Search,
    retailer: Literal["blinkit", "zepto", "instamart", "bigbasket", "jiomart"] | None = None,
    same_pin: bool = False,
):
    selected = location.view(db, user.id)
    pin = selected["pincode"]
    term = search_term(q)
    size, unit = food_graph.weight(q)
    ingredient = grocery_ingredient(db, term)
    if config.OFFLINE:
        # Keep static storefront snapshots in /grocery-web with separate source labels.
        # Never imply local stock or live retailer access for a saved observation.
        return {
            "items": [],
            "location": selected,
            "state": "offline",
            "message": "Offline mode: showing stored public price references and planning estimates. No live stock, delivery fees or checkout totals are verified.",
            "estimate": ingredient_estimate(db, selected["city"], term, ingredient),
            "references": market_prices.grocery_references(
                db,
                selected["city"],
                ingredient.id if ingredient else singular_ingredient(term),
                name=ingredient.name if ingredient else None,
            ),
        }
    if not pin:
        return {
            "items": [],
            "location": selected,
            "state": "needs_location",
            "message": "Set a delivery pincode to check grocery prices.",
            "estimate": ingredient_estimate(db, selected["city"], term, ingredient),
        }
    try:
        raw = retailer_prices(term, pin, retailer)
        results = food_graph.remember_retail(db, priced_groceries(term, raw), pin)
        failure = ""
    except HTTPException as error:
        results = []
        failure = str(error.detail)
    message = ""
    state = "ready"
    nearby = None
    if not results:
        results = saved_groceries(db, term, [pin]).get(pin, [])
        if retailer:
            vendor = grocery_provider.RETAILERS[retailer][0]
            results = [row for row in results if row["vendor"] == vendor]
        if results:
            state = "saved"
            message = f"Showing saved shelf observations for {pin}. Check the dates and confirm stock with the retailer."
        elif not same_pin and (
            nearby := nearby_groceries(db, term, selected, live=not failure, retailer=retailer)
        ):
            state = "nearby"
            message = f"No matching prices in the feed for {pin}. Nearby observations are marked by source pincode."
        elif failure:
            state = "unavailable"
            message = failure
        else:
            state = "empty"
            message = f"The retailer feed has no matching shelf prices for {pin}. Availability at your address is unknown."
    shown = nearby["items"] if nearby else results
    if nearby:
        shown = sorted(shown, key=lambda row: datetime.fromisoformat(row["observed_at"]), reverse=True)
    shown = sorted(shown, key=lambda row: (not row["fresh"], row["available"] is not True))
    if size and unit:
        exact = [
            row for row in shown if row.get("pack_quantity") == size and row.get("pack_unit") == unit
        ]
        shown = exact + [row for row in shown if row not in exact]
        if not exact and shown:
            size_message = (
                "Other pack sizes are shown because the requested size was unavailable in the results."
            )
            message = f"{message} {size_message}".strip()
    if nearby:
        nearby["items"] = shown[:20]
    return {
        "items": [] if nearby else shown[:20],
        "nearby": nearby,
        "location": selected,
        "state": state,
        "message": message,
        "estimate": ingredient_estimate(db, selected["city"], term, ingredient),
        "references": []
        if shown
        else market_prices.grocery_references(
            db,
            selected["city"],
            ingredient.id if ingredient else singular_ingredient(term),
            name=ingredient.name if ingredient else None,
        ),
    }


def exact_product(row):
    return row.get("product_id") or "title:" + food_graph.words(food_graph.UNIT.sub(" ", row["title"]))


@router.get("/grocery-web")
def grocery_web(db: DB, user: Account, q: Search):
    selected = location.view(db, user.id)
    term = search_term(q)
    ingredient = grocery_ingredient(db, term)
    ingredient_id = ingredient.id if ingredient else None
    rows = public_prices.grocery_rows(q, selected, grocery_match, ingredient_id=ingredient_id)
    size, unit = food_graph.weight(q)
    alternatives = (
        public_prices.grocery_rows(term, selected, grocery_match, ingredient_id=ingredient_id)
        if not rows and size and unit
        else []
    )
    return {
        "items": rows,
        "alternatives": alternatives,
        "estimate": ingredient_estimate(db, selected["city"], term, ingredient),
    }


@router.post("/basket")
def baskets(body: BasketRequest, db: DB, user: Account):
    pin = location.view(db, user.id)["pincode"]
    ids = {key for line in body.lines for key in line.offers}
    records = (
        db.scalars(
            select(RetailObservation)
            .where(
                RetailObservation.provider == "rewalto",
                RetailObservation.pincode == pin,
                RetailObservation.listing.in_(ids),
            )
            .order_by(RetailObservation.observed_at.desc())
        ).all()
        if pin and (not grocery_provider.PRODUCTION or grocery_provider.provider_key())
        else []
    )
    offers = {}
    for row in records:
        offers.setdefault(row.listing, observed_row(row.attributes))

    choices, all_vendors, identities = [], set(), set()
    for line in body.lines:
        allowed = [offers[key] for key in line.offers if key in offers]
        if len(allowed) != len(line.offers):
            raise HTTPException(
                409,
                "At least one selection belongs to a different pincode or has expired from this search.",
            )
        identities_here = {exact_product(row) for row in allowed}
        units = {row.get("pack_unit") for row in allowed}
        if len(identities_here) != 1 or len(units) != 1 or None in units:
            raise HTTPException(
                422,
                "Only identical product identities with comparable pack units can share a basket line.",
            )
        identity = next(iter(identities_here))
        if identity in identities:
            raise HTTPException(422, "Combine quantities for the same product in one line.")
        identities.add(identity)
        unit = next(iter(units))
        by_store = {}
        for row in allowed:
            if not row.get("pack_quantity") or not row.get("price") or row["available"] is not True:
                continue
            quantity = row["pack_quantity"]
            count = acquisition.ceil_div(line.required, quantity)
            cost = row["price"] * count
            choice = dict(
                row,
                packs=count,
                required=line.required,
                leftover=count * quantity - line.required,
                subtotal=cost,
                used_value=acquisition.ceil_div(row["price"] * line.required, quantity),
            )
            old = by_store.get(row["vendor"])
            if old is None or (not row["fresh"], cost) < (not old["fresh"], old["subtotal"]):
                by_store[row["vendor"]] = choice
        all_vendors.update(by_store)
        choices.append((allowed[0]["title"], unit, by_store))

    results = []
    for vendor in sorted(all_vendors) + ["Split retailers"]:
        selected, missing = [], []
        for title, _, by_store in choices:
            row = (
                (
                    min(by_store.values(), key=lambda item: (not item["fresh"], item["subtotal"]))
                    if by_store
                    else None
                )
                if vendor == "Split retailers"
                else by_store.get(vendor)
            )
            if row is None:
                missing.append(title)
            else:
                selected.append(row)
        if vendor == "Split retailers" and len({row["vendor"] for row in selected}) < 2:
            continue
        results.append(
            {
                "vendor": vendor,
                "rows": selected,
                "missing": missing,
                "subtotal": sum(row["subtotal"] for row in selected),
                "checkout": None,
                "complete": not missing,
                "historical": any(not row["fresh"] for row in selected),
            }
        )
    return {
        "items": results,
        "pincode": pin,
        "missing_all": [title for title, _, rows in choices if not rows],
    }


def delivery_query(q, cap):
    stated_cap = re.search(r"\b(?:under|below|up to)\s*(?:₹|rs\.?\s*)?(\d{1,5}(?:\.\d{1,2})?)", q, re.I)
    if stated_cap and cap is None:
        cap = int(Decimal(stated_cap[1]) * 100)
    if stated_cap:
        q = q[: stated_cap.start()] + " " + q[stated_cap.end() :]
    return re.sub(r"\b(?:biriyani|briyani)\b", "biryani", q, flags=re.I).strip(), cap


@router.get("/food-web")
def food_web(
    db: DB, user: Account, q: Search, cap: Annotated[int | None, Query(ge=1, le=10_000_000)] = None
):
    term, cap = delivery_query(q, cap)
    return {"items": public_prices.food_rows(term, location.view(db, user.id), cap)}


@router.get("/prepared")
def prepared(
    request: Request,
    db: DB,
    user: Account,
    q: Search,
    cap: Annotated[int | None, Query(ge=1, le=10_000_000)] = None,
):
    selected = location.view(db, user.id)
    q, cap = delivery_query(q, cap)
    query = (
        select(ShopQuote)
        .outerjoin(Recipe, ShopQuote.recipe_id == Recipe.id)
        .where(
            ShopQuote.user_id == user.id,
            ShopQuote.city == selected["city"],
            ShopQuote.channel.in_(("delivery", "nearby")),
        )
    )
    if selected["pincode"]:
        query = query.where(ShopQuote.pincode == selected["pincode"])
    else:
        query = query.where(ShopQuote.pincode == "", ShopQuote.area == selected["area"])
    words = [
        word
        for word in food_graph.words(q).split()
        if word
        not in {
            "a",
            "the",
            "under",
            "near",
            "me",
            "rs",
            "find",
            "want",
            "for",
            "my",
            "around",
            "pickup",
            "delivery",
        }
        and not word.isdigit()
    ]
    for word in words[:8]:
        variants = (word, "biriyani", "briyani") if word == "biryani" else (word,)
        query = query.where(
            or_(
                *(func.lower(ShopQuote.title).contains(term, autoescape=True) for term in variants),
                *(func.lower(Recipe.name).contains(term, autoescape=True) for term in variants),
            )
        )
    rows = []
    for quote in db.scalars(query.order_by(ShopQuote.observed_at.desc(), ShopQuote.id.desc()).limit(35)):
        evidence = quote.evidence or {}
        if any(
            public_prices.excluded_venue(value)
            for value in (evidence.get("restaurant"), quote.vendor, quote.title)
        ):
            continue
        fresh = not config.OFFLINE and acquisition.is_fresh(quote, now())
        total = (
            evidence.get("total")
            if evidence.get("kind") == "checkout"
            else (
                quote.price + quote.fees
                if quote.fees is not None and evidence.get("kind") != "menu"
                else None
            )
        )
        if cap is not None and (total if total is not None else quote.price) > cap:
            continue
        rows.append(
            {
                **acquisition.amount_view(quote),
                "observed_total": total,
                "fresh": fresh,
                "checkout": total
                if fresh and quote.available and quote.price >= quote.minimum
                else None,
            }
        )
    live, swiggy_status = (
        ([], "offline") if config.OFFLINE else swiggy.menu_items(request, selected, q.strip(), cap)
    )
    live = [
        row
        for row in live
        if not any(
            public_prices.excluded_venue(value)
            for value in (
                (row.get("evidence") or {}).get("restaurant"),
                row.get("vendor"),
                row.get("title"),
            )
        )
    ]
    return {"items": live + rows, "location": selected, "swiggy_status": swiggy_status}
