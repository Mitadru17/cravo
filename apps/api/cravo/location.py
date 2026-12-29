"""User-triggered location resolution and nearby OpenStreetMap places."""

import json
import os
import re
from math import asin, cos, radians, sin, sqrt
from pathlib import Path
from statistics import median
from threading import Lock
from time import monotonic, sleep
from typing import Annotated, Literal

import httpx
from fastapi import APIRouter, HTTPException, Query
from pydantic import Field, model_validator

from . import acquisition, discovery, grocery_provider, ledger, market_prices
from .auth import DB, Account
from .config import OFFLINE
from .models import FoodSettings, Profile, now
from .phase3_schema import Pin, Text
from .schemas import City, Input

router = APIRouter(prefix="/food/location", tags=["Shopping location"])
CENTRES = {
    "Bengaluru": (12.972, 77.594),
    "Chennai": (13.083, 80.271),
    "Delhi": (28.614, 77.209),
    "Hyderabad": (17.385, 78.487),
    "Mumbai": (19.076, 72.878),
    "Pune": (18.52, 73.857),
}
CITY_ALIASES = {"Bangalore": "Bengaluru", "New Delhi": "Delhi", "Bombay": "Mumbai"}
OSM = "https://www.openstreetmap.org"
GEO = "https://nominatim.openstreetmap.org"
TAGS = {
    "supermarket": "Supermarket",
    "greengrocer": "Produce shop",
    "grocery": "Grocery shop",
    "convenience": "Kirana or convenience shop",
    "butcher": "Meat shop",
    "seafood": "Fish shop",
    "marketplace": "Market",
    "food_court": "Food court",
    "canteen": "Canteen",
    "restaurant": "Restaurant",
    "fast_food": "Fast food",
    "cafe": "Café",
    "ice_cream": "Ice cream shop",
    "bakery": "Bakery",
}
EATERY_CATEGORIES = {
    TAGS[k] for k in ("restaurant", "fast_food", "cafe", "food_court", "canteen", "ice_cream")
}
lock = Lock()
last_geocode = 0.0
SNAPSHOT = Path(__file__).with_name("data") / "local-markets.json"
# This exact OSM node was reported unusable by a local user. The upstream
# record is an amenity=marketplace node from Dec 2013 with no address,
# hours or website. No verified present-day replacement was found.
# Suppress only its stable ID; unrelated shops with similar names remain.
UNVERIFIED_PLACE_IDS = {"node/2587475453"}
NONFOOD_PLACE = re.compile(
    r"\b(?:couriers?|stationer(?:y|ies)|xerox|cigarette|footwear|footprint|sports planet|babys planet)\b",
    re.I,
)


class Point(Input):
    lat: Annotated[float, Field(ge=8, le=38, allow_inf_nan=False)]
    lon: Annotated[float, Field(ge=68, le=98, allow_inf_nan=False)]
    accuracy: Annotated[int, Field(ge=0, le=100_000)] | None = None


class ShoppingLocation(Input):
    city: City
    area: Text = ""
    pincode: Pin = ""
    state: Text = ""
    source: Literal["manual", "openstreetmap"] = "manual"
    point: Point | None = None
    pincode_approximate: bool = False

    @model_validator(mode="after")
    def check_selection(self):
        if self.source == "manual" and self.point:
            raise ValueError("Use location detection to save an approximate map position.")
        return self


def agent():
    return {
        "User-Agent": "Cravo/0.7 (user-triggered location for a food planning app; "
        + os.getenv("CRAVO_MAP_CONTACT", "localhost development")
        + ")"
    }


def osm_geo(kind, params):
    if OFFLINE:
        raise HTTPException(503, "Live geocoding is disabled offline. Choose your city and pincode.")

    def lookup():
        global last_geocode
        discovery.reserve("openstreetmap-geocode", 24)
        with lock:
            sleep(max(0, 1.05 - (monotonic() - last_geocode)))
            try:
                result = httpx.get(f"{GEO}/{kind}", params=params, headers=agent(), timeout=5)
                result.raise_for_status()
                return result.json()
            except (httpx.HTTPError, ImportError, ValueError):
                raise HTTPException(
                    503, "Location lookup is temporarily unavailable. Enter a pincode instead."
                ) from None
            finally:
                last_geocode = monotonic()

    return discovery.cached(("geocode", kind, tuple(sorted(params.items()))), lookup, 86_400)


def safe_pin(value):
    return value if isinstance(value, str) and re.fullmatch(r"[1-9][0-9]{5}", value) else ""


def postal_areas(city):
    try:
        rows = grocery_provider.postal_directory(city)
    except HTTPException:
        return []
    areas = {}
    for row in rows:
        if not isinstance(row, dict) or not isinstance(row.get("city"), str):
            continue
        if CITY_ALIASES.get(row["city"], row["city"]) != city:
            continue
        pin, lat, lon = safe_pin(row.get("pincode")), row.get("lat"), row.get("lng")
        if not pin or type(lat) not in (int, float) or type(lon) not in (int, float):
            continue
        if not (8 <= lat <= 38 and 68 <= lon <= 98):
            continue
        coverage = row.get("kept") or {}
        retailers = coverage.get("retailers", []) if isinstance(coverage, dict) else []
        retailers = (
            sorted(
                set(grocery_provider.RETAILERS).intersection(
                    store for store in retailers if isinstance(store, str)
                )
            )
            if isinstance(retailers, list)
            else []
        )
        areas[pin] = {
            "pincode": pin,
            "area": str(row.get("area") or "")[:80],
            "lat": lat,
            "lon": lon,
            "retailers": len(retailers),
            "retailer_keys": retailers,
        }
    return list(areas.values())


@router.get("/pincodes")
def find_pincodes(user: Account, city: City, q: Annotated[str, Query(min_length=2, max_length=80)]):
    term = re.sub(r"[^a-z0-9]", "", q.casefold())
    if city == "Bengaluru" and term in {"rrnagar", "rajarajeshwarinagar", "rajarajeshwarinagara"}:
        return [{"area": "Rajarajeshwarinagar", "pincode": "560098"}]
    if len(term) < 2:
        return []
    return [
        {"area": row["area"], "pincode": row["pincode"]}
        for row in postal_areas(city)
        if term in re.sub(r"[^a-z0-9]", "", row["area"].casefold()) or row["pincode"].startswith(term)
    ][:6]


def resolve_point(point):
    lat, lon = round(point.lat, 3), round(point.lon, 3)
    result = osm_geo(
        "reverse",
        {
            "lat": lat,
            "lon": lon,
            "format": "jsonv2",
            "zoom": 16,
            "addressdetails": 1,
            "accept-language": "en",
        },
    )
    address = result.get("address", {}) if isinstance(result, dict) else {}
    if address.get("country_code") != "in":
        raise HTTPException(422, "Choose an Indian shopping location.")
    city = next((address[k] for k in ("city", "town", "municipality", "county") if address.get(k)), "")
    city = CITY_ALIASES.get(city, city)
    if city not in CENTRES:
        raise HTTPException(
            422, "This city is outside the supported shopping areas. Choose a supported city manually."
        )
    area = next(
        (address[k] for k in ("suburb", "neighbourhood", "city_district", "village") if address.get(k)),
        "",
    )
    pin = safe_pin(address.get("postcode"))
    approximate = (point.accuracy or 0) > 1000
    if not pin:
        candidates = postal_areas(city)
        closest = min(
            candidates, key=lambda row: distance(lat, lon, row["lat"], row["lon"]), default=None
        )
        if closest and distance(lat, lon, closest["lat"], closest["lon"]) <= 4:
            pin, approximate = closest["pincode"], True
    return ShoppingLocation(
        city=city,
        area=str(area)[:80],
        pincode=pin,
        pincode_approximate=bool(pin and approximate),
        state=str(address.get("state") or "")[:80],
        source="openstreetmap",
        point=Point(lat=lat, lon=lon, accuracy=point.accuracy),
    )


def view(db, user_id):
    profile = db.get(Profile, user_id)
    row = db.get(FoodSettings, user_id)
    preference = row.location if row and row.location else {}
    return dict(
        city=profile.city if profile else "Bengaluru",
        area=row.area if row else "",
        pincode=row.pincode if row else "",
        pincode_approximate=preference.get("pincode_approximate", False),
        state=preference.get("state", ""),
        source=preference.get("source", "manual"),
        point=preference.get("point"),
        updated_at=preference.get("updated_at"),
        country="IN",
        previous=preference.get("previous"),
    )


@router.get("")
def current_location(db: DB, user: Account):
    return view(db, user.id)


@router.post("/resolve")
def reverse(body: Point, user: Account):
    return resolve_point(body)


@router.put("")
def select_location(body: ShoppingLocation, db: DB, user: Account):
    ledger.lock_account(db, user.id)
    profile = db.get(Profile, user.id)
    if profile is None:
        raise HTTPException(422, "Save your profile before choosing a shopping location.")
    before = view(db, user.id)
    profile.city = body.city
    row = db.get(FoodSettings, user.id)
    if row is None:
        row = FoodSettings(user_id=user.id, **acquisition.settings(db, user.id))
        db.add(row)
    row.area, row.pincode = body.area, body.pincode
    previous = before.pop("previous", None)
    if (before["city"], before["area"], before["pincode"]) != (body.city, body.area, body.pincode) and (
        before["area"] or before["pincode"]
    ):
        previous = before
    if previous:
        previous["point"] = None
        previous["source"] = "manual"
    row.location = {
        "previous": previous,
        "state": body.state,
        "source": body.source,
        "pincode_approximate": bool(body.pincode and body.pincode_approximate),
        "updated_at": now().isoformat(),
        "point": dict(
            lat=round(body.point.lat, 3), lon=round(body.point.lon, 3), accuracy=body.point.accuracy
        )
        if body.point
        else None,
    }
    db.commit()
    return view(db, user.id)


def distance(lat, lon, other_lat, other_lon):
    a, b = radians(lat), radians(other_lat)
    delta = sin((b - a) / 2) ** 2 + cos(a) * cos(b) * sin(radians(other_lon - lon) / 2) ** 2
    return round(12_742 * asin(sqrt(min(1, delta))), 2)


def normalize_place(item):
    if not isinstance(item, dict):
        return None
    tags = item.get("tags") or {}
    name = tags.get("name:en") or tags.get("name")
    kind = tags.get("shop") or tags.get("amenity")
    element, identity = item.get("type"), item.get("id")
    coordinate = item.get("center") or item
    lat, lon = coordinate.get("lat"), coordinate.get("lon")
    if not (
        isinstance(name, str)
        and name.strip()
        and kind in TAGS
        and not NONFOOD_PLACE.search(name)
        and element in {"node", "way", "relation"}
        and type(identity) is int
        and f"{element}/{identity}" not in UNVERIFIED_PLACE_IDS
        and type(lat) in {int, float}
        and type(lon) in {int, float}
    ):
        return None
    return {
        "id": f"{element}/{identity}",
        "name": name[:120],
        "category": TAGS[kind],
        "group": "eateries" if TAGS[kind] in EATERY_CATEGORIES else "groceries",
        "lat": lat,
        "lon": lon,
        "address": ", ".join(
            str(tags[k]) for k in ("addr:street", "addr:suburb", "addr:postcode") if tags.get(k)
        )[:160],
        "hours": str(tags.get("opening_hours") or "")[:120],
        "url": f"{OSM}/{element}/{identity}",
    }


def nearby_places(lat, lon, radius):
    if OFFLINE:
        return []

    def lookup():
        discovery.reserve("overpass", 18)
        area = f"(around:{radius},{lat},{lon})"
        query = (
            '[out:json][timeout:7];(nwr["shop"~"^(supermarket|greengrocer|grocery|convenience|butcher|seafood|bakery)$"]["name"]'
            + area
            + ';nwr["amenity"="marketplace"]["name"]'
            + area
            + ';) -> .groceries; (nwr["amenity"~"^(restaurant|fast_food|cafe|food_court|canteen|ice_cream)$"]["name"]'
            + area
            + ";) -> .eateries; .groceries out center 100; .eateries out center 100;"
        )
        try:
            response = httpx.get(
                "https://overpass-api.de/api/interpreter",
                params={"data": query},
                headers=agent(),
                timeout=7,
            )
            response.raise_for_status()
            body = response.json()
            return [place for item in body.get("elements", [])[:200] if (place := normalize_place(item))]
        except (httpx.HTTPError, ImportError, ValueError, TypeError, AttributeError):
            raise HTTPException(503, "Live map search is temporarily unavailable.") from None

    return discovery.cached(("nearby-osm-v2", lat, lon, radius), lookup, 3600)


def map_centre(selected):
    if selected["point"]:
        return selected["point"]["lat"], selected["point"]["lon"], "detected area"
    if selected["pincode"]:
        try:
            rows = osm_geo(
                "search",
                {
                    "postalcode": selected["pincode"],
                    "countrycodes": "in",
                    "format": "jsonv2",
                    "addressdetails": 1,
                    "limit": 4,
                },
            )
            for row in rows if isinstance(rows, list) else []:
                address = row.get("address", {})
                if safe_pin(address.get("postcode")) == selected["pincode"]:
                    lat, lon = float(row["lat"]), float(row["lon"])
                    return round(lat, 3), round(lon, 3), "postal area"
        except (HTTPException, ValueError, KeyError, TypeError):
            pass
        for row in postal_areas(selected["city"]):
            if row["pincode"] == selected["pincode"]:
                return round(row["lat"], 3), round(row["lon"], 3), "postal area"
        # A local OSM snapshot can locate the mapped postal area when both
        # live geocoding and the retailer directory are unavailable. Its
        # median shop coordinates are only a search centre, never user GPS.
        if SNAPSHOT.is_file():
            try:
                points = [
                    place
                    for item in json.loads(SNAPSHOT.read_text())
                    if item.get("tags", {}).get("addr:postcode") == selected["pincode"]
                    and (place := normalize_place(item))
                ]
            except (ValueError, OSError, TypeError):
                points = []
            if points:
                return (
                    round(median(place["lat"] for place in points), 3),
                    round(median(place["lon"] for place in points), 3),
                    "mapped postal area",
                )
    return *CENTRES[selected["city"]], "city centre"


@router.get("/markets")
def markets(
    db: DB,
    user: Account,
    radius: Annotated[int, Query(ge=1000, le=5000)] = 2500,
    lat: Annotated[float | None, Query(ge=8, le=38)] = None,
    lon: Annotated[float | None, Query(ge=68, le=98)] = None,
):
    selected = view(db, user.id)
    if lat is not None and lon is not None:
        lat, lon, scope = round(lat, 3), round(lon, 3), "visible area"
    else:
        lat, lon, scope = map_centre(selected)
    state = "OpenStreetMap · area search"
    try:
        places = nearby_places(lat, lon, radius)
    except HTTPException:
        places = []
        state = "Live search unavailable · OpenStreetMap snapshot"
    if not places and SNAPSHOT.is_file():
        state = "OpenStreetMap snapshot · November 2026"
        raw = json.loads(SNAPSHOT.read_text()) if SNAPSHOT.is_file() else []
        places = [place for item in raw if (place := normalize_place(item))]
    places = sorted(
        ({**row, "distance": distance(lat, lon, row["lat"], row["lon"])} for row in places),
        key=lambda row: (row["distance"], row["id"]),
    )
    # Separate caps prevent dense restaurant results from hiding grocery shops and vice versa.
    selected_places = []
    counts = {"groceries": 0, "eateries": 0}
    seen = set()
    for row in places:
        group = row["group"]
        if (
            row["id"] in UNVERIFIED_PLACE_IDS
            or row["id"] in seen
            or row["distance"] > radius / 1000
            or counts[group] >= 60
        ):
            continue
        selected_places.append(row)
        counts[group] += 1
        seen.add(row["id"])
    return dict(
        places=selected_places,
        coverage="Partial mapped results; nearby places may be missing.",
        counts=counts,
        centre={"lat": lat, "lon": lon},
        scope=scope,
        source=state,
        location=selected,
    )


def likely_shop_types(ingredient):
    from .food_graph import category, words

    # These are shopping suggestions only, not inventory information.
    general = [TAGS[key] for key in ("grocery", "convenience", "supermarket", "marketplace")]
    name = words(ingredient.name)
    if ingredient.id in {"chilli", "garlic", "ginger", "coriander", "mint", "curry-leaves", "fenugreek-greens"} or category(name) in {"fruit", "vegetables"}:
        return [TAGS["greengrocer"], *general]
    if category(name) == "meat":
        primary = "seafood" if re.search(r"\b(?:fish|shrimp|prawn|salmon|tilapia|mackerel)\b", name) else "butcher"
        return [TAGS[primary], TAGS["supermarket"], TAGS["marketplace"]]
    return general


@router.get("/prices")
def area_prices(db: DB, user: Account, q: Annotated[str, Query(min_length=2, max_length=80)]):
    from .commerce import grocery_ingredient, ingredient_estimate
    from .food_graph import ingredient_search

    selected = view(db, user.id)
    term = q.strip()
    ingredient = grocery_ingredient(db, term)
    if ingredient is not None:
        needs = [{"id": ingredient.id, "name": ingredient.name}]
    else:
        statement, _ = ingredient_search(db, term)
        needs = [{"id": item.id, "name": item.name} for item in db.scalars(statement.limit(4))]
    status = ""
    if needs:
        try:
            market_prices.refresh_retail(db, selected["city"])
        except HTTPException:
            status = "Open Prices is temporarily unavailable. Showing any saved regional readings."
    rows = market_prices.market_rows(db, selected["city"], needs)
    estimate = ingredient_estimate(db, selected["city"], term, ingredient) if ingredient else None
    # Prefer actual regional retail observations if available, excluding wholesale
    # readings that cannot be represented as a kirana retail quote.
    retail = [row for row in rows if ingredient and row["ingredient"] == ingredient.id and row["kind"] == "retail observation"]
    if retail:
        estimate = {
            "ingredient": ingredient.name,
            "ingredient_id": ingredient.id,
            "city": selected["city"],
            "date": max(row["date"] for row in retail),
            "paise_per_kg": int(median(row["paise_per_kg"] for row in retail)),
            "source": "Open Prices regional retail observations · median of dated readings",
            "modelled": False,
        }
    return {"items": rows, "status": status, "estimate": estimate,
            "shop_types": likely_shop_types(ingredient) if ingredient else []}
