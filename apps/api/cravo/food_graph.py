"""Names and source records that bridge ingredient, retail and inventory identities."""

import json
import os
import re
import unicodedata
from datetime import datetime, timedelta
from difflib import get_close_matches
from hashlib import sha256
from pathlib import Path
from typing import Annotated

from fastapi import APIRouter, HTTPException, Query
from sqlalchemy import case, func, or_, select
from sqlalchemy.dialects.postgresql import insert as postgres_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert

from . import discovery, grocery_provider
from .acquisition import aware, settings
from .auth import DB, Account
from .catalogue import ingredient_view, profile_context
from .config import OFFLINE, PRODUCTION
from .models import GroceryProduct, GroceryVariant, Ingredient, RetailObservation, now

router = APIRouter(prefix="/food/graph", tags=["Food Graph"])
ALIASES = {
    "oats": ("oats", "oatmeal", "rolled oats", "quick oats", "jai"),
    "rice": ("rice", "white rice", "chawal", "chaval", "চাল", "चावल"),
    "basmati-rice": ("basmati", "basmati rice"),
    "brown-rice": ("brown rice",),
    "tomato": (
        "tomato",
        "tomatoes",
        "tomato local",
        "tmto",
        "tamatar",
        "tamato",
        "टमाटर",
        "तमाटर",
        "টমেটো",
    ),
    "onion": ("onion", "onions", "pyaz", "pyaaz", "piyaz", "प्याज", "পেঁয়াজ"),
    "carrot": ("carrot", "carrots", "gajar", "गाजर"),
    "cucumber": ("cucumber", "cucumbers", "kheera", "kakdi", "खीरा"),
    "lentils": ("red lentils", "masoor dal", "masur dal", "masoor dhal", "मसूर दाल", "মসুর ডাল"),
    "paneer": ("paneer", "fresh paneer", "panir", "पनीर", "পনির"),
    "milk": ("milk", "whole milk", "doodh", "dudh", "दूध"),
    "curd": ("curd", "yogurt", "dahi", "doi", "दही"),
    "egg": ("egg", "eggs", "anda", "ande", "अंडे"),
    "banana": ("banana", "bananas", "kela", "केला", "কলা"),
    "apple": ("apple", "apples", "seb", "सेब"),
    "ginger": ("ginger", "adrak", "अदरक"),
    "garlic": ("garlic", "lahsun", "lehsun", "लहसुन"),
    "chilli": ("green chilli", "hari mirch", "हरी मिर्च"),
    "spinach": ("spinach", "palak", "पालक"),
    "coriander": ("coriander leaves", "dhaniya", "dhania", "धनिया"),
    "cumin": ("cumin", "jeera", "jira", "जीरा"),
    "turmeric": ("turmeric", "haldi", "हल्दी"),
    "salt": ("salt", "namak", "नमक", "tata salt"),
    "oil": ("sunflower oil",),
    "atta": ("atta", "wheat flour", "whole wheat flour", "aata", "आटा"),
    "mustard-oil": ("mustard oil", "sarson tel", "sarson oil", "सरसों तेल"),
    "chicken-breast": ("chicken breast", "boneless chicken breast"),
    "semolina": ("semolina", "rava", "sooji", "suji", "सूजी"),
    "raw-potato": ("potato", "potatoes", "aloo", "aalu", "आलू"),
    "poha": ("poha", "flattened rice", "chira", "चिवड़ा", "চিঁড়ে"),
    "tofu": ("tofu", "bean curd", "firm tofu"),
    "peanuts": ("peanuts", "peanut", "groundnuts", "groundnut", "moongphali", "kadalekayi"),
    "chickpeas": ("chickpea", "chickpeas", "kabuli chana", "chana", "garbanzo"),
    "dry-moong": ("whole moong", "dry moong", "whole mung", "sabut moong"),
    "split-moong": ("moong dal", "mung dal", "yellow moong dal", "hesaru bele"),
    "split-toor": ("toor dal", "tur dal", "arhar dal", "split pigeon peas", "togari bele"),
    "split-urad": ("urad dal", "split black gram", "uddina bele"),
    "ragi-flour": ("ragi", "ragi flour", "finger millet flour", "nachni", "ರಾಗಿ"),
    "curry-leaves": ("curry leaves", "kadi patta", "karibevu", "ಕರಿಬೇವು"),
    "jaggery": ("jaggery", "gur", "gud", "bella", "গুড়"),
    "split-chana": ("chana dal", "split bengal gram", "kadale bele"),
    "maida": ("maida", "plain flour", "refined wheat flour"),
    "soaked-sago": ("soaked sabudana", "soaked sago", "soaked tapioca pearls"),
}
NAMED_FOODS = [
    json.loads(line)
    for line in (Path(__file__).with_name("data") / "ingredient-coverage.jsonl").read_text().splitlines()
]
for food in NAMED_FOODS:
    ALIASES[food["id"]] = tuple(dict.fromkeys((*ALIASES.get(food["id"], ()), *food["aliases"])))

NONFOOD = re.compile(
    r"\b(?:detergent|dishwash\w*|soap|shampoo|toothpaste|toothbrush|saniti[sz]er|cleaner|"
    r"tissue|wipes|garbage|diapers?|conditioner|body wash|laundry|pet food|toilet roll|"
    r"surface spray|handwash|sanitary pads|floor wash)\b",
    re.I,
)
UNIT = re.compile(
    r"(?<!\w)(\d+(?:[.,]\d+)?)\s*(kg|kgs|gms|grams?|gm|g|litres?|liters?|ltr|ml|l|pcs?|pieces?|eggs|count)\b",
    re.I,
)
BARCODE = Annotated[str, Query(pattern=r"^\d{8,14}$")]
FIELDS = "code,product_name,product_name_en,brands,quantity,product_quantity,product_quantity_unit,image_front_small_url,image_front_url,nutriments,allergens_tags,ingredients_text,categories_tags,link,countries_tags"
CATEGORIES = {
    "grains": (
        "oats",
        "rice",
        "wheat",
        "couscous",
        "semolina",
        "atta",
        "bread",
        "wrap",
        "poha",
        "ragi",
        "millet",
        "flour",
        "grain",
        "pasta",
    ),
    "pulses": ("lentil", "dal", "pea", "bean", "mung", "rajma", "tofu", "chickpea", "peanut"),
    "fruit": ("apple", "banana", "dates", "lemon", "mango", "fruit", "orange", "guava", "papaya"),
    "dairy": ("paneer", "cheese", "curd", "milk", "yogurt", "butter", "ghee"),
    "eggs": ("egg",),
    "meat": (
        "chicken",
        "fish",
        "pork",
        "duck",
        "beef",
        "meat",
        "mutton",
        "lamb",
        "shrimp",
        "turkey",
        "tilapia",
        "mackerel",
        "salmon",
    ),
    "oils": ("oil",),
    "spices": (
        "salt",
        "pepper",
        "spice",
        "cumin",
        "turmeric",
        "coriander",
        "chilli",
        "ginger",
        "garlic",
    ),
    "vegetables": (
        "tomato",
        "cucumber",
        "onion",
        "carrot",
        "spinach",
        "potato",
        "brinjal",
        "gourd",
        "pumpkin",
        "radish",
        "yam",
        "corn",
        "beet",
        "vegetable",
    ),
    "snacks": ("snack", "biscuit", "chips", "chocolate", "cracker", "cookie"),
    "drinks": ("beverage", "juice", "tea", "coffee", "soda", "water"),
}


def words(text):
    value = unicodedata.normalize("NFKC", text).casefold()
    return " ".join(re.sub(r"[^\w\u0900-\u09ff\u0b80-\u0cff]+", " ", value).split())


def category(name):
    text = words(name)
    if re.search(r"\b(?:oat|soy|soya|almond|coconut) milk\b", text):
        return "drinks"
    for key, terms in CATEGORIES.items():
        if any(re.search(rf"\b{term}s?\b", text) for term in terms):
            return key
    return "other"


def weight(text):
    from decimal import Decimal

    match = UNIT.search(text)
    if not match:
        return None, None
    number = Decimal(match[1].replace(",", "."))
    fragment = match[2].casefold()
    unit = (
        "ml"
        if fragment in {"l", "ml", "ltr", "litre", "litres", "liter", "liters"}
        else ("g" if fragment.startswith(("g", "kg")) else "each")
    )
    number *= 1000 if fragment in {"kg", "kgs", "l", "ltr", "litre", "litres", "liter", "liters"} else 1
    if number != int(number) or not 0 < number <= 100_000:
        return None, None
    return int(number), unit


def ingredient_match(db, title, *, fuzzy=False):
    clean = words(UNIT.sub(" ", title))
    if not clean or NONFOOD.search(clean):
        return None, None
    alias_keys = {}
    for key, aliases in ALIASES.items():
        for alias in aliases:
            alias_keys.setdefault(alias, set()).add(key)
    names = {alias: next(iter(keys)) for alias, keys in alias_keys.items() if len(keys) == 1}
    if clean in names and (row := db.get(Ingredient, names[clean])):
        return row, "matched"
    if fuzzy:
        phrase = next(
            (
                alias
                for alias in sorted(names, key=len, reverse=True)
                if len(alias) > 3 and re.search(rf"\b{re.escape(alias)}\b", clean)
            ),
            None,
        )
        close = get_close_matches(clean, names, n=1, cutoff=0.83) if not phrase else []
        alias = phrase or (close[0] if close else None)
        if alias and (row := db.get(Ingredient, names[alias])):
            return row, "review"
    return None, None


def ingredient_card(row, prices, pantry, day, city):
    result = ingredient_view(row, prices, pantry, day, city)
    result.update(kind="ingredient", unit="g", aliases=list(ALIASES.get(row.id, ())))
    return result


def product_card(row):
    return dict(
        id=row.barcode,
        kind="product",
        barcode=row.barcode,
        name=row.product.name,
        brand=row.product.brand,
        category=row.product.category,
        ingredient_id=row.product.ingredient_id,
        pack=row.pack,
        quantity=row.quantity,
        unit=row.unit,
        observed_at=aware(row.observed_at),
        **row.details,
    )


def gtin(value):
    return (
        isinstance(value, str)
        and len(value) in {8, 12, 13, 14}
        and value.isascii()
        and value.isdigit()
        and sum(int(digit) * (3 if index % 2 else 1) for index, digit in enumerate(reversed(value))) % 10
        == 0
    )


def off_headers():
    contact = os.getenv("OPEN_FOOD_FACTS_CONTACT", "").strip()
    if PRODUCTION and not contact:
        raise HTTPException(503, "Packaged-product discovery is unavailable for this deployment.")
    return {"User-Agent": f"Cravo/0.5 ({contact or 'local-development cravo@example.com'})"}


def normalize_product(data):
    if not isinstance(data, dict) or not gtin(str(data.get("code", ""))):
        return None
    name = str(data.get("product_name_en") or data.get("product_name") or "").strip()[:150]
    if not name or NONFOOD.search(name):
        return None
    barcode = str(data["code"])
    brand = str(data.get("brands") or "").strip()[:100]
    pack = str(data.get("quantity") or "").strip()[:70]
    quantity, unit = weight(pack)
    raw = data.get("nutriments")
    nutrient_columns = {
        "energy-kcal_100g": "calories",
        "proteins_100g": "protein",
        "carbohydrates_100g": "carbs",
        "fat_100g": "fat",
        "fiber_100g": "fibre",
    }
    nutrition = {
        key: raw[source]
        for source, key in nutrient_columns.items()
        if isinstance(raw, dict)
        and type(raw.get(source)) in {int, float}
        and 0 <= raw[source] <= (1000 if key == "calories" else 100)
    }
    lookup = data.get("image_front_small_url") or data.get("image_front_url")
    image = discovery.valid_url(lookup, {"images.openfoodfacts.org", "static.openfoodfacts.org"})
    info = data.get("allergens_tags")
    tags = [str(tag).removeprefix("en:")[:60] for tag in info[:24]] if isinstance(info, list) else []
    return dict(
        barcode=barcode,
        name=name,
        brand=brand,
        pack=pack,
        quantity=quantity,
        unit=unit,
        details=dict(
            image=image,
            image_source="Open Food Facts contributors" if image else None,
            image_license="CC BY-SA 3.0" if image else None,
            source="Open Food Facts",
            source_url=f"https://world.openfoodfacts.org/product/{barcode}",
            nutrients=nutrition,
            allergens=tags,
            allergens_verified=False,
            ingredients_text=str(data.get("ingredients_text") or "")[:900],
            license="ODbL 1.0",
            product_detail=bool(data.get("_detail")),
            region=("India" if "en:india" in (data.get("countries_tags") or []) else None),
        ),
    )


def upsert(db, table, values, key):
    insert = postgres_insert if db.bind.dialect.name == "postgresql" else sqlite_insert
    statement = insert(table).values(values)
    db.execute(
        statement.on_conflict_do_update(
            index_elements=key,
            set_={field: getattr(statement.excluded, field) for field in values if field not in key},
        )
    )


def remember_products(db, data):
    variants = []
    for row in data:
        if not (payload := normalize_product(row)):
            continue
        current = db.get(GroceryVariant, payload["barcode"])
        if (
            current
            and current.details.get("product_detail")
            and not payload["details"]["product_detail"]
        ):
            variants.append(payload["barcode"])
            continue
        name, brand = payload.pop("name"), payload.pop("brand")
        identity = sha256((words(brand) + "|" + words(UNIT.sub(" ", name))).encode()).hexdigest()[:32]
        ingredient, match = ingredient_match(db, name)
        upsert(
            db,
            GroceryProduct,
            dict(
                id=identity,
                name=name,
                brand=brand,
                category=category(name),
                ingredient_id=ingredient.id if match else None,
            ),
            ["id"],
        )
        upsert(
            db,
            GroceryVariant,
            dict(
                product_id=identity,
                observed_at=datetime.fromisoformat(row["_fetched_at"])
                if row.get("_fetched_at")
                else now(),
                **payload,
            ),
            ["barcode"],
        )
        variants.append(payload["barcode"])
    if variants:
        db.commit()
    rows = db.scalars(select(GroceryVariant).where(GroceryVariant.barcode.in_(variants))).all()
    return [product_card(row) for row in rows]


def find_barcode(db, code):
    if not gtin(code):
        raise HTTPException(422, "Enter a complete EAN, UPC or GTIN with a valid check digit.")
    row = db.get(GroceryVariant, code)
    if OFFLINE:
        if row:
            return {**product_card(row), "stale": True}
        raise HTTPException(404, "No saved barcode match offline. Search the local ingredient catalogue or add manually.")
    if row and row.details.get("product_detail") and now() - aware(row.observed_at) < timedelta(days=7):
        return product_card(row)

    def lookup():
        discovery.reserve("off-product", 60)
        value = discovery.get_json(
            f"https://world.openfoodfacts.org/api/v3/product/{code}",
            {"fields": FIELDS},
            off_headers(),
            missing_ok=True,
        ).get("product")
        return (
            {**value, "_fetched_at": now().isoformat(), "_detail": True}
            if isinstance(value, dict)
            else None
        )

    try:
        product = discovery.cached(("off-barcode", code), lookup, 86_400)
    except HTTPException as error:
        if row:
            return {**product_card(row), "stale": True}
        if error.status_code != 404:
            raise
        product = None
    saved = remember_products(db, [product]) if product else []
    if not saved:
        raise HTTPException(404, "This barcode has no verified product match. You can add it manually.")
    return saved[0]


@router.get("/barcode/{code}")
def barcode(code: str, db: DB, user: Account):
    return find_barcode(db, code)


def ingredient_search(db, q):
    term = words(q)
    exact = {key for key, aliases in ALIASES.items() if term and term in aliases}
    matches = {
        key for key, aliases in ALIASES.items() if term and any(term in alias for alias in aliases)
    }
    if term and (match := ingredient_match(db, q, fuzzy=True)[0]):
        matches.add(match.id)
    statement = select(Ingredient)
    if term:
        statement = statement.where(
            or_(
                Ingredient.id.in_(matches),
                func.lower(Ingredient.name).contains(term, autoescape=True),
            )
        ).order_by(case((Ingredient.id.in_(exact), 0), (Ingredient.id.in_(matches), 1), else_=2))
    else:
        statement = statement.order_by(case((Ingredient.id.startswith("fdc-"), 1), else_=0))
    return statement.order_by(Ingredient.name, Ingredient.id), matches


@router.get("/search")
def search(
    db: DB,
    user: Account,
    q: Annotated[str, Query(max_length=100)] = "",
    offset: Annotated[int, Query(ge=0, le=5000)] = 0,
):
    term = words(q)
    statement, matches = ingredient_search(db, q)
    total = db.scalar(select(func.count()).select_from(statement.order_by(None).subquery()))
    rows = db.scalars(statement.offset(offset).limit(12)).all()
    ingredients = []
    if rows:
        day, city, prices, pantry = profile_context(db, user.id, [row.id for row in rows])
        ingredients = [ingredient_card(row, prices, pantry, day, city) for row in rows]
    products = select(GroceryVariant).join(GroceryProduct)
    if term:
        products = products.where(
            or_(
                func.lower(GroceryProduct.name).contains(term, autoescape=True),
                func.lower(GroceryProduct.brand).contains(term, autoescape=True),
                GroceryProduct.ingredient_id.in_(matches),
            )
        )
    variants = (
        db.scalars(products.order_by(GroceryVariant.observed_at.desc()).limit(6)).all()
        if offset == 0
        else []
    )
    return dict(
        ingredients=ingredients,
        products=[product_card(row) for row in variants],
        next_offset=offset + 12 if offset + 12 < total else None,
        total=total,
    )


@router.get("/products")
def products(db: DB, user: Account, q: Annotated[str, Query(min_length=3, max_length=80)]):
    term = words(q)
    if OFFLINE:
        statement = select(GroceryVariant).join(GroceryProduct)
        for word in term.split():
            statement = statement.where(or_(func.lower(GroceryProduct.name).contains(word, autoescape=True),
                                            func.lower(GroceryProduct.brand).contains(word, autoescape=True)))
        saved = db.scalars(statement.order_by(GroceryProduct.name).limit(8)).all()
        return [{**product_card(row), "stale": True} for row in saved]

    def lookup():
        discovery.reserve("off-search", 20)
        fields = "code,product_name,product_name_en,brands,quantity,image_front_small_url,countries_tags"
        try:
            data = discovery.get_json(
                "https://world.openfoodfacts.org/cgi/search.pl",
                {
                    "search_terms": term,
                    "search_simple": 1,
                    "action": "process",
                    "json": 1,
                    "tagtype_0": "countries",
                    "tag_contains_0": "contains",
                    "tag_0": "india",
                    "page_size": 8,
                    "fields": fields,
                },
                off_headers(),
            )
            products = data.get("products", [])
        except HTTPException:
            discovery.reserve("off-search-fallback", 10)
            data = discovery.get_json(
                "https://search.openfoodfacts.org/search",
                {
                    "q": term,
                    "page_size": 8,
                    "fields": fields,
                },
                off_headers(),
            )
            products = data.get("hits", [])
        return [
            {**row, "_fetched_at": now().isoformat()} for row in products[:8] if isinstance(row, dict)
        ]

    rows = discovery.cached(("off-search", term), lookup, 21_600)
    # The legacy keyword endpoint can return unrelated products. Recheck locally.
    candidates = [
        row
        for row in rows
        if isinstance(row, dict)
        and all(
            word
            in words(
                str(row.get("product_name_en") or row.get("product_name") or "")
                + " "
                + str(row.get("brands") or "")
            )
            for word in term.split()
        )
    ]
    return remember_products(db, candidates)


@router.get("/local-offers")
def local_offers(db: DB, user: Account, q: Annotated[str, Query(min_length=2, max_length=80)]):
    pin = settings(db, user.id)["pincode"]
    return remember_retail(db, grocery_provider.search_packs(q, pin), pin)


def remember_retail(db, rows, pin):
    for row in rows:
        if row.get("id"):
            upsert(
                db,
                RetailObservation,
                dict(
                    provider="rewalto",
                    listing=row["id"],
                    pincode=pin,
                    observed_at=datetime.fromisoformat(row["observed_at"]),
                    barcode=None,
                    attributes=row,
                ),
                ["provider", "listing", "pincode", "observed_at"],
            )
    if rows:
        db.commit()
    return rows
