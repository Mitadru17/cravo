"""Supplemental retail observations and an explicit wholesale evidence feed."""

import csv
from datetime import date, datetime, timedelta
from decimal import ROUND_HALF_UP, Decimal, InvalidOperation
from pathlib import Path

from sqlalchemy import select

from . import config
from .config import IST, today
from .discovery import cached, get_json, reserve
from .grocery_provider import grams
from .models import Price, RetailObservation

BASE = "https://prices.openfoodfacts.org"
AGMARKNET = "https://data.gov.in/resource/current-daily-price-various-commodities-various-markets-mandi"
CITIES = {"Bengaluru": ("Bengaluru", "Bangalore"), "Delhi": ("Delhi", "New Delhi")}
MANDI = {
    "tomato": "tomato",
    "onion": "onion",
    "potato": "raw-potato",
    "rice": "rice",
    "cauliflower": "cauliflower",
    "cabbage": "cabbage",
}


def minor(price):
    try:
        amount = Decimal(str(price).replace(",", "")) * 100
        return (
            int(amount.quantize(Decimal("1"), rounding=ROUND_HALF_UP))
            if 0 < amount <= 100_000_000
            else None
        )
    except (InvalidOperation, ValueError):
        return None


def open_prices(city):
    if config.OFFLINE:
        return []

    def lookup():
        reserve("open-prices", 18)
        headers = {"User-Agent": "Cravo/0.6 (Open Prices retailer observation reader)"}
        names = CITIES.get(city, (city,))
        locations = get_json(
            BASE + "/api/v1/locations",
            {
                "osm_address_city__like": names[0],
                "osm_address_country_code": "IN",
                "size": 30,
            },
            headers,
        )
        ids = [
            row["id"]
            for row in locations.get("items", [])
            if isinstance(row, dict)
            and row.get("osm_address_city") in names
            and row.get("osm_address_country_code") == "IN"
            and type(row.get("id")) is int
        ]
        if not ids:
            return []
        result = get_json(
            BASE + "/api/v1/prices",
            {
                "location_id__in": ",".join(map(str, ids)),
                "currency": "INR",
                "size": 50,
                "order_by": "-date",
                "date__gte": str(today() - timedelta(days=60)),
            },
            headers,
        )
        return [
            row
            for row in result.get("items", [])
            if isinstance(row, dict) and row.get("location_id") in ids
        ]

    return cached(("open-prices-city", city), lookup, 3600)


def refresh_retail(db, city):
    if config.OFFLINE:
        return
    from .acquisition import PACK_MATCH, pack_matches
    from .food_graph import upsert

    for reading in open_prices(city):
        product = reading.get("product") or {}
        location = reading.get("location") or {}
        proof = reading.get("proof") or {}
        title = product.get("product_name") or ""
        if (
            reading.get("currency") != "INR"
            or type(reading.get("id")) is not int
            or not location.get("osm_name")
            or proof.get("type") not in {"RECEIPT", "PRICE_TAG"}
        ):
            continue
        try:
            observed = date.fromisoformat(reading.get("date") or "")
        except ValueError:
            continue
        if not today() - timedelta(days=60) <= observed <= today():
            continue
        weight = grams(product.get("quantity"))
        price = minor(reading.get("price"))
        name = next((key for key in PACK_MATCH if pack_matches(key, title)), None)
        if not weight or not price or not name:
            continue
        upsert(
            db,
            RetailObservation,
            dict(
                provider="open-prices",
                listing=str(reading["id"]),
                pincode=(location.get("osm_address_postcode") or "")[:6],
                observed_at=datetime.combine(observed, datetime.min.time(), tzinfo=IST),
                barcode=None,
                attributes=dict(
                    city=city,
                    ingredient=name,
                    market=location["osm_name"][:100],
                    price=price,
                    quantity=weight,
                    unit="g",
                    kind="retail observation",
                    proof=proof["type"],
                    paise_per_kg=price * 1000 // weight,
                    date=str(observed),
                    url=f"{BASE}/prices/{reading['id']}",
                ),
            ),
            ["provider", "listing", "pincode", "observed_at"],
        )
    db.commit()


def market_rows(db, city, needs):
    if not needs:
        return []
    records = db.scalars(
        select(RetailObservation)
        .where(
            RetailObservation.provider.in_(("open-prices", "agmarknet")),
            RetailObservation.observed_at >= datetime.now(IST) - timedelta(days=60),
        )
        .order_by(RetailObservation.observed_at.desc())
        .limit(1000)
    )
    names = {part["id"]: part["name"] for part in needs}
    result = []
    for record in records:
        row = record.attributes
        if row.get("city") == city and row.get("ingredient") in names:
            result.append({**row, "name": names[row["ingredient"]], "provider": record.provider})
    return result[:30]


def import_mandi(db, path, city, district):
    """Accept the official AGMARKNET export. Prices are per 100 kg and stay wholesale."""
    from .food_graph import upsert

    counter = 0
    with open(path, encoding="utf-8-sig", newline="") as data:
        for original in csv.DictReader(data):
            row = {
                key.casefold().replace("_", " ").strip(): value.strip()
                for key, value in original.items()
                if key and value
            }
            if row.get("district", "").casefold() != district.casefold():
                continue
            ingredient = MANDI.get(row.get("commodity", "").casefold())
            if not ingredient or not row.get("market"):
                continue
            try:
                observed = datetime.strptime(row["arrival date"], "%d/%m/%Y").date()
            except (KeyError, ValueError):
                continue
            low, modal, high = [minor(row.get(f"{label} price")) for label in ("min", "modal", "max")]
            if not all((low, modal, high)) or not low <= modal <= high or observed > today():
                continue
            identity = "|".join(
                [city, row["market"], ingredient, row.get("variety", ""), row.get("grade", "")]
            )
            from hashlib import sha256

            upsert(
                db,
                RetailObservation,
                dict(
                    provider="agmarknet",
                    listing=sha256(identity.encode()).hexdigest(),
                    pincode="",
                    observed_at=datetime.combine(observed, datetime.min.time(), tzinfo=IST),
                    barcode=None,
                    attributes=dict(
                        city=city,
                        ingredient=ingredient,
                        market=row["market"][:100],
                        variety=row.get("variety", "")[:80],
                        price=modal,
                        quantity=100,
                        unit="kg",
                        kind="wholesale mandi observation",
                        date=str(observed),
                        paise_per_kg=modal // 100,
                        low=low // 100,
                        high=high // 100,
                        url=AGMARKNET,
                    ),
                ),
                ["provider", "listing", "pincode", "observed_at"],
            )
            counter += 1
    return counter


CONSUMER_RETAIL = "https://fcainfoweb.nic.in/Reports/DB/DBprices.aspx"
# shortcut: use the published dated extract until a stable Consumer Affairs data feed is available.
CONSUMER_SNAPSHOT = Path(__file__).with_name("data") / "consumer-retail-2026-11-25.csv"
BENCHMARK_INGREDIENTS = {
    "atta": "atta",
    "milk": "milk",
    "onion": "onion",
    "potato": "raw-potato",
    "rice": "rice",
    "tomato": "tomato",
    "cauliflower": "cauliflower",
    "cabbage": "cabbage",
}


def grocery_references(db, city, ingredient, name=None):
    key = BENCHMARK_INGREDIENTS.get(ingredient, ingredient)
    name = name or ingredient.title()
    regional = market_rows(db, city, [{"id": key, "name": name}])
    result = [
        {
            "name": row["name"],
            "date": row["date"],
            "unit": "kg",
            "price": row["paise_per_kg"],
            "scope": f"{row['market']} · {row['kind']}",
            "source": "AGMARKNET" if row["provider"] == "agmarknet" else "Open Prices",
            "url": row["url"],
        }
        for row in regional[:2]
    ]
    with CONSUMER_SNAPSHOT.open(encoding="utf-8") as source:
        for row in csv.DictReader(source):
            if row["ingredient"] != key:
                continue
            observed = date.fromisoformat(row["date"])
            if today() - timedelta(days=60) <= observed <= today():
                result.append(
                    {
                        "name": row["name"],
                        "date": row["date"],
                        "unit": row["unit"],
                        "price": minor(row["price"]),
                        "scope": "India retail average (historical)"
                        if today() - observed > timedelta(days=14)
                        else "India retail average",
                        "source": "Department of Consumer Affairs",
                        "url": CONSUMER_RETAIL,
                    }
                )
    return result


def consumer_price_estimates(day):
    """Dated official retail averages, for planning only (no DB writes)."""
    with CONSUMER_SNAPSHOT.open(encoding="utf-8") as source:
        for row in csv.DictReader(source):
            observed = date.fromisoformat(row["date"])
            amount = minor(row["price"])
            if row["unit"] != "kg" or not amount or not day - timedelta(days=60) <= observed <= day:
                continue
            yield Price(
                ingredient_id=row["ingredient"],
                city="India",
                observed_on=observed,
                paise_per_kg=amount,
                source="Department of Consumer Affairs · India retail average (dated benchmark)",
            )


def published_pack_estimates(day):
    """Planning-only gram costs derived from manually reviewed public pack snapshots."""
    from .public_prices import SOURCES

    for item in SOURCES["groceries"]:
        key = item.get("ingredient_id")
        if not key or not item.get("planning_note") or item.get("city"):
            continue
        observed = date.fromisoformat(item["checked_at"])
        weight = grams(item["pack"]) or item.get("min_grams")
        if not weight or not day - timedelta(days=60) <= observed <= day:
            continue
        amount = (item["price"] * 1000 + weight - 1) // weight
        yield Price(
            ingredient_id=key,
            city="India",
            observed_on=observed,
            paise_per_kg=amount,
            source=f"{item['vendor']} public pack snapshot (not local); {item['planning_note']}",
        )
