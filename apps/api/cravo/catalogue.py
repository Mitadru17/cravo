import re
from datetime import datetime, timedelta
from typing import Annotated, Literal
from uuid import uuid4

from fastapi import APIRouter, HTTPException, Query
from pydantic import Field, StringConstraints
from sqlalchemy import String, cast, func, or_, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert

from . import acquisition, discovery
from .auth import DB, Account
from .config import today
from .media import ASSETS, local_image
from .models import (
    Ingredient,
    PersonalRecipe,
    Profile,
    Recipe,
    RecipeIngredient,
    RecipeSource,
    SavedRecipe,
    now,
)
from .recommend import (
    DIET_ORDER,
    JAIN_INGREDIENTS,
    PRICE_LIFETIME,
    normalize,
    recipe_view,
    regional_prices,
)
from .schemas import Diet, Input, Minutes, Tool

router = APIRouter(prefix="/food/catalogue")
PHOTO_IDS = frozenset(
    "oats banana salt rice lentils egg tofu chicken-breast apple tomato carrot cucumber spinach onion peas paneer okra brown-rice atta mustard-oil coconut raw-potato cauliflower cabbage ginger garlic cumin turmeric curd chickpeas rajma lemon".split()
)
ALIASES = {"dal": "lentils", "curd": "yogurt", "aubergine": "eggplant", "scallions": "spring onion"}
EXTERNAL_TTL = timedelta(days=1)
Title = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=160)]
Line = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=500)]


class PersonalInput(Input):
    name: Title
    description: Annotated[str, StringConstraints(strip_whitespace=True, max_length=400)] = ""
    minutes: Minutes | None = None
    servings: int = Field(ge=1, le=20)
    ingredients: list[Title] = Field(min_length=1, max_length=25)
    instructions: list[Line] = Field(min_length=1, max_length=20)


def image_for(part_id):
    return local_image("ingredients", part_id, PHOTO_IDS)


def base_recipe(key, name, status, saved):
    return dict(
        id=key,
        name=name,
        status=status,
        saved=key in saved,
        diet=None,
        minutes=None,
        prep_minutes=None,
        cook_minutes=None,
        equipment=[],
        instructions=[],
        ingredients=[],
        tags=[],
        allergens=[],
        allergens_verified=False,
        nutrition=None,
        cost=None,
        pricing="missing",
        serving_grams=None,
        servings=None,
        description="",
        image=None,
        image_source=None,
        cuisine=None,
        category=None,
        aliases=[],
        source_ids={},
        source=None,
        source_url=None,
        observed_at=None,
        stale=False,
        video=None,
    )


def local_view(row, prices, pantry, saved, day):
    from .food_graph import category

    data = recipe_view(row, prices, day)
    for part, component in zip(data["ingredients"], row.ingredients):
        ingredient = component.ingredient
        part.update(
            measure=None,
            image=image_for(part["id"]),
            category=category(ingredient.name),
            pantry=pantry.get(part["id"], 0),
            nutrients=ingredient.nutrients,
            nutrition_url=f"https://fdc.nal.usda.gov/food-details/{ingredient.fdc_id}/nutrients"
            if ingredient.fdc_id
            else None,
        )
    return {
        **base_recipe(row.id, row.name, "catalogued", saved),
        **data,
        "source": "Cravo kitchen",
        "cuisine": next((tag.split(":", 1)[1] for tag in row.tags if tag.startswith("cuisine:")), None),
        "aliases": [tag[6:] for tag in row.tags if tag.startswith("alias:")],
        "prep_minutes": next((int(tag[5:]) for tag in row.tags if tag.startswith("prep:")), None),
        "cook_minutes": next((int(tag[5:]) for tag in row.tags if tag.startswith("cook:")), None),
        "source_ids": {"cravo": row.id},
        "allergens_verified": all(part["known"] for part in data["ingredients"]),
        "image_source": "Wikimedia Commons"
        if data["image"] in ASSETS
        else "Cravo recipe illustration"
        if data["image"]
        else None,
        "image_credit": ASSETS.get(data["image"]),
    }


def source_view(row, saved, ingredient_map):
    source = row.payload
    data = base_recipe(row.key, row.title, "source", saved)
    data.update(
        source=source["source"],
        source_ids={source.get("provider", "themealdb"): source["id"]},
        source_url=source["url"],
        cuisine=source["cuisine"] or None,
        category=source["category"] or None,
        image=source["image"],
        image_source=source["source"] if source["image"] else None,
        video=source["video"],
        source_license=source.get("license"),
        instructions=[line.strip() for line in source["instructions"].splitlines() if line.strip()],
        observed_at=acquisition.aware(row.fetched_at),
        stale=now() - acquisition.aware(row.fetched_at) > EXTERNAL_TTL,
    )
    for part in source["ingredients"]:
        ingredient = ingredient_map.get(normalize(part["name"]))
        data["ingredients"].append(
            {
                **part,
                "id": ingredient.id if ingredient else None,
                "grams": None,
                "image": image_for(ingredient.id) if ingredient else None,
            }
        )
    return data


def personal_view(row, saved):
    data = base_recipe(row.key, row.title, "personal", saved)
    data.update(
        row.payload,
        ingredients=[
            dict(name=line, measure=None, id=None, grams=None, image=None)
            for line in row.payload["ingredients"]
        ],
        source="Your kitchen",
        source_ids={"personal": row.key},
    )
    return data


def ingredient_lookup(db):
    ingredients = db.execute(select(Ingredient.id, Ingredient.name)).all()
    names = {normalize(item.name): item for item in ingredients}
    safe_aliases = {"apple", "banana", "carrot", "cucumber", "onion", "paneer", "spinach", "tomato"}
    names.update({item.id: item for item in ingredients if item.id in safe_aliases})
    return names


def saved_keys(db, user_id):
    return set(db.scalars(select(SavedRecipe.key).where(SavedRecipe.user_id == user_id)))


def duplicate(candidate, existing):
    names = normalize(candidate["name"])
    ingredients = {normalize(part["name"]) for part in candidate["ingredients"]}
    for previous in existing:
        if names != normalize(previous["name"]) or candidate["id"] == previous["id"]:
            continue
        if any(
            candidate[field] and previous[field] and candidate[field] != previous[field]
            for field in ("cuisine", "equipment")
        ):
            continue
        other = {normalize(part["name"]) for part in previous["ingredients"]}
        if ingredients and other and len(ingredients & other) / len(ingredients | other) >= 0.8:
            return True
    return False


def search_terms(q):
    stripped = re.sub(
        r"(?:₹|\brs\.?\s*|\bunder\s+|\bbelow\s+)\s*\d+(?:\.\d{1,2})?|\b\d+[- ]*min(?:ute)?s?\b",
        " ",
        q.casefold(),
    )
    skip = {
        "something",
        "a",
        "and",
        "for",
        "with",
        "under",
        "meal",
        "meals",
        "recipe",
        "recipes",
        "high",
        "protein",
        "fibre",
        "fiber",
        "vegan",
        "vegetarian",
        "eggetarian",
        "jain",
        "non",
        "veg",
        "dinner",
        "lunch",
        "because",
        "i",
        "am",
        "tired",
        "quick",
        "kettle",
        "stove",
        "microwave",
    }
    return [word for word in re.findall(r"[a-z]+", stripped) if word not in skip][:6]


def contains(column, words):
    return or_(*(func.lower(column).contains(word, autoescape=True) for word in words))


def related_filter(words):
    words = words + [ALIASES[word] for word in words if word in ALIASES]
    ingredient = Recipe.ingredients.any(
        RecipeIngredient.ingredient.has(contains(Ingredient.name, words))
    )
    return or_(
        contains(Recipe.name, words),
        contains(Recipe.description, words),
        contains(cast(Recipe.tags, String), words),
        ingredient,
    )


def source_key(row):
    prefix = "wikibooks" if row.get("provider") == "wikibooks" else "mealdb"
    return f"{prefix}--{row['id']}"


def remember(db, rows):
    if not rows:
        return
    insert = pg_insert if db.bind.dialect.name == "postgresql" else sqlite_insert
    values = [
        dict(
            key=source_key(row),
            title=row["name"],
            fetched_at=datetime.fromisoformat(row["observed_at"]),
            payload=row,
        )
        for row in {source_key(item): item for item in rows}.values()
    ]
    statement = insert(RecipeSource).values(values)
    db.execute(
        statement.on_conflict_do_update(
            index_elements=[RecipeSource.key],
            set_={
                field: getattr(statement.excluded, field) for field in ("title", "fetched_at", "payload")
            },
        )
    )
    db.commit()


def get_source(db, key):
    row = db.get(RecipeSource, key)
    if (
        row
        and now() - acquisition.aware(row.fetched_at) <= EXTERNAL_TTL
        and (
            row.payload.get("inspected")
            if row.key.startswith("wikibooks--")
            else row.payload.get("instructions")
        )
    ):
        return row
    try:
        source, identifier = key.split("--", 1)
        item = (
            discovery.wiki_recipe(identifier)
            if source == "wikibooks"
            else discovery.external_recipe(identifier)
        )
    except HTTPException:
        if row:
            return row
        raise
    remember(db, [item])
    return db.get(RecipeSource, key, populate_existing=True)


def profile_context(db, user_id, ingredient_ids=None):
    day = today()
    # The catalogue never uses the profile's equipment/restriction lists here.
    city = db.scalar(select(Profile.city).where(Profile.user_id == user_id)) or "Bengaluru"
    return (
        day,
        city,
        regional_prices(db, city, day, ingredient_ids),
        acquisition.available_pantry(db, user_id, day),
    )


def recipe_context(db, user_id, rows):
    if not rows:
        return today(), {}, {}
    keys = {part.ingredient_id for row in rows for part in row.ingredients}
    day, _, prices, pantry = profile_context(db, user_id, keys)
    return day, prices, pantry


def duplicate_signature(row):
    """Only identity data is required to compare a sourced dish with local rows."""
    return {
        "id": row.id,
        "name": row.name,
        "ingredients": [{"name": part.ingredient.name} for part in row.ingredients],
        "cuisine": next((tag[8:] for tag in row.tags if tag.startswith("cuisine:")), None),
        "equipment": sorted(tool.id for tool in row.equipment),
    }


REGIONAL_CUISINES = {
    "North India": ("North Indian", "Punjabi", "Punjabi-inspired", "Kashmir", "Rajasthan", "Himachal Pradesh", "Uttarakhand"),
    "South India": ("South Indian", "South Indian-inspired", "Andhra Pradesh", "Karnataka", "Karnataka-inspired", "Kerala", "Tamil Nadu", "Tamil-inspired", "Telangana"),
    "East India": ("Bengali", "Bengali-inspired", "Odisha", "Bihar", "Bihari"),
    "Northeast India": ("Assam", "Assamese-inspired", "Manipur", "Meghalaya", "Mizoram", "Nagaland", "Sikkim", "Arunachal Pradesh", "Tripura"),
    "West India": ("Gujarati", "Gujarati-inspired", "Maharashtrian", "Maharashtrian-inspired", "Goa"),
    "Central India": ("Madhya Pradesh", "Chhattisgarh"),
}


@router.get("/cuisines")
def cuisines(db: DB, user: Account):
    available = {
        tag[8:]
        for tags in db.scalars(select(Recipe.tags))
        for tag in tags
        if tag.startswith("cuisine:")
    }
    return sorted(available | {
        group for group, members in REGIONAL_CUISINES.items()
        if available.intersection(members)
    })


@router.get("")
def catalogue(
    db: DB,
    user: Account,
    q: Annotated[str, Query(max_length=100)] = "",
    scope: Literal["local", "external", "saved", "ingredients"] = "local",
    diet: Diet | None = None,
    equipment: Tool | None = None,
    minutes: Annotated[int, Query(ge=1, le=180)] | None = None,
    cuisine: Annotated[str, Query(max_length=70)] = "",
    offset: Annotated[int, Query(ge=0, le=5000)] = 0,
    limit: Annotated[int, Query(ge=1, le=24)] = 12,
):
    from .recommend import parse_request

    words = search_terms(q)
    if scope == "ingredients":
        from .food_graph import ingredient_search

        statement, _ = ingredient_search(db, q)
        total = db.scalar(select(func.count()).select_from(statement.order_by(None).subquery()))
        rows = db.scalars(statement.offset(offset).limit(limit)).all()
        items = []
        if rows:
            day, city, prices, pantry = profile_context(db, user.id, [row.id for row in rows])
            items = [ingredient_view(item, prices, pantry, day, city) for item in rows]
        return dict(
            items=items,
            next_offset=offset + limit if offset + limit < total else None,
            total=total,
        )

    try:
        parsed, _ = parse_request(q)
    except ValueError:
        raise HTTPException(422, "Check the spending or time limit in your search.") from None
    diet = diet or parsed.diet
    minutes = minutes or parsed.minutes
    equipment = equipment or next(
        (tool for tool in ("kettle", "stove", "microwave") if tool in q.casefold()), None
    )
    if scope == "external" and (not words or diet or equipment or minutes or parsed.cap is not None):
        return dict(items=[], next_offset=None, total=0, state="restricted" if words else "ready")
    profile = db.get(Profile, user.id)
    jain_profile = bool(profile and profile.diet == "jain")
    jain_filter = diet == "jain" or jain_profile
    if scope == "external":
        if jain_profile:
            return dict(items=[], next_offset=None, total=0, state="restricted")
        saved = saved_keys(db, user.id)
        state = "ready"
        rows = []
        term = " ".join(words)
        try:
            recognized_cuisine = term in {
                "indian",
                "thai",
                "japanese",
                "korean",
                "italian",
                "chinese",
                "mexican",
            }
            rows = discovery.discover(term, "cuisine" if recognized_cuisine else "name")
            if not rows and len(words) == 1:
                rows = discovery.discover(term, "ingredient")
        except HTTPException:
            state = "unavailable"
        if not rows:
            try:
                rows = discovery.wiki_discover(term)
            except HTTPException:
                state = "unavailable"
        remember(db, rows)
        statement = select(RecipeSource).where(contains(RecipeSource.title, words))
        if rows:
            statement = select(RecipeSource).where(
                RecipeSource.key.in_([source_key(row) for row in rows])
            )
        # shortcut: source results are capped to bound cross-provider deduplication, use an indexed source snapshot beyond 240 matches.
        candidates = db.scalars(
            statement.order_by(RecipeSource.title, RecipeSource.key).limit(240)
        ).all()
        ingredients = ingredient_lookup(db) if candidates else {}
        local = (
            db.scalars(select(Recipe).where(related_filter(words)).limit(24)).all() if candidates else []
        )
        known = [duplicate_signature(row) for row in local]
        items = []
        for candidate in candidates:
            item = source_view(candidate, saved, ingredients)
            if not duplicate(item, known + items):
                items.append(item)
        return dict(
            items=items[offset : offset + limit],
            next_offset=offset + limit if offset + limit < len(items) else None,
            total=len(items),
            state=state,
        )

    saved = saved_keys(db, user.id)
    if scope == "saved":
        statement = select(SavedRecipe).where(SavedRecipe.user_id == user.id)
        if words:
            statement = statement.where(contains(SavedRecipe.name, words))
        total = db.scalar(select(func.count()).select_from(statement.subquery()))
        rows = db.scalars(
            statement.order_by(SavedRecipe.name, SavedRecipe.key).offset(offset).limit(limit)
        ).all()
        keys = [row.key for row in rows]
        # Fetch each source table once. Recipe's selectin relationships also
        # load over the whole page rather than three queries per saved recipe.
        local = (
            {row.id: row for row in db.scalars(select(Recipe).where(Recipe.id.in_(keys))).all()}
            if keys
            else {}
        )
        unmatched = [key for key in keys if key not in local]
        sources = (
            {
                row.key: row
                for row in db.scalars(select(RecipeSource).where(RecipeSource.key.in_(unmatched)))
            }
            if unmatched
            else {}
        )
        unmatched = [key for key in unmatched if key not in sources]
        personal = (
            {
                row.key: row
                for row in db.scalars(
                    select(PersonalRecipe).where(
                        PersonalRecipe.user_id == user.id, PersonalRecipe.key.in_(unmatched)
                    )
                )
            }
            if unmatched
            else {}
        )
        ingredients = ingredient_lookup(db) if sources else {}
        day, prices, pantry = recipe_context(db, user.id, list(local.values()))
        items = []
        for row in rows:
            if row.key in local:
                items.append(local_view(local[row.key], prices, pantry, saved, day))
            elif row.key in sources:
                items.append(source_view(sources[row.key], saved, ingredients))
            elif row.key in personal:
                items.append(personal_view(personal[row.key], saved))
            else:
                items.append(base_recipe(row.key, row.name, "source", saved))
        return dict(
            items=items, next_offset=offset + limit if offset + limit < total else None, total=total
        )

    statement = select(Recipe)
    if cuisine:
        members = next((members for group, members in REGIONAL_CUISINES.items() if group.casefold() == cuisine.casefold()), (cuisine,))
        statement = statement.where(or_(*(
            func.lower(cast(Recipe.tags, String)).contains(f'"cuisine:{name.casefold()}"', autoescape=True)
            for name in members
        )))
    if words:
        statement = statement.where(related_filter(words))
    if jain_filter:
        statement = statement.where(
            Recipe.diet.in_(("vegan", "vegetarian")),
            Recipe.ingredients.any(),
            ~Recipe.ingredients.any(
                or_(
                    ~RecipeIngredient.ingredient_id.in_(JAIN_INGREDIENTS),
                    RecipeIngredient.ingredient.has(Ingredient.allergens_known.is_(False)),
                )
            ),
        )
    if jain_filter and profile and profile.diet == "vegan":
        statement = statement.where(Recipe.diet == "vegan")
    if diet == "omnivore":
        statement = statement.where(Recipe.diet == "omnivore")
    elif diet and diet != "jain":
        statement = statement.where(
            Recipe.diet.in_([value for value in DIET_ORDER if DIET_ORDER[value] <= DIET_ORDER[diet]])
        )
    if equipment:
        statement = statement.where(Recipe.equipment.any(id=equipment))
    if minutes:
        statement = statement.where(Recipe.minutes <= minutes)
    order = (Recipe.name, Recipe.id)
    if words:
        phrase = " ".join(words)
        exact = " ".join(q.casefold().split())
        order = (
            (func.lower(Recipe.name) == exact).desc(),
            func.lower(cast(Recipe.tags, String)).contains(f'"alias:{exact}"', autoescape=True).desc(),
            func.lower(Recipe.name).contains(phrase, autoescape=True).desc(),
            contains(Recipe.name, words).desc(),
            *order,
        )
    # shortcut: cap and nutrient ranking evaluate the curated subset locally, index published recipe estimates if it grows.
    ranked = parsed.cap is not None or parsed.goal is not None
    statement = statement.order_by(*order)
    personal_rows = []
    local_offset = offset
    slots = limit
    total = (
        0 if ranked else db.scalar(select(func.count()).select_from(statement.order_by(None).subquery()))
    )
    if not (diet or jain_filter or equipment or minutes or cuisine or ranked):
        personal = select(PersonalRecipe).where(PersonalRecipe.user_id == user.id)
        if words:
            personal = personal.where(contains(PersonalRecipe.title, words))
        count = db.scalar(select(func.count()).select_from(personal.subquery()))
        total += count
        if offset < count:
            personal_rows = db.scalars(
                personal.order_by(PersonalRecipe.title, PersonalRecipe.key).offset(offset).limit(slots)
            ).all()
        local_offset = max(0, offset - count)
        slots -= len(personal_rows)
    if not ranked:
        statement = statement.offset(local_offset).limit(slots)
    rows = db.scalars(statement).all() if slots else []
    day, prices, pantry = recipe_context(db, user.id, rows)
    items = [personal_view(row, saved) for row in personal_rows]
    items.extend(local_view(row, prices, pantry, saved, day) for row in rows)
    if parsed.cap is not None:
        items = [row for row in items if row["pricing"] == "estimated" and row["cost"] <= parsed.cap]
    if parsed.goal:
        nutrient = "protein" if parsed.goal == "high-protein" else "fibre"
        items.sort(key=lambda item: -item["nutrition"][nutrient])
    if ranked:
        total = len(items)
        items = items[offset : offset + limit]
    return dict(items=items, next_offset=offset + limit if offset + limit < total else None, total=total)


def ingredient_view(item, prices, pantry, day, city):
    from .food_graph import category

    price = prices.get(item.id)
    return dict(
        id=item.id,
        name=item.name,
        category=category(item.name),
        image=image_for(item.id),
        image_credit=ASSETS.get(image_for(item.id)),
        nutrients=item.nutrients,
        nutrition_source=item.fdc_description,
        nutrition_url=f"https://fdc.nal.usda.gov/food-details/{item.fdc_id}/nutrients"
        if item.fdc_id
        else None,
        allergens=item.allergens,
        known=item.allergens_known,
        pantry=pantry.get(item.id, 0),
        price=dict(
            paise_per_kg=price.paise_per_kg,
            source=price.source,
            observed_on=price.observed_on,
            city=price.city,
            stale=day - price.observed_on > timedelta(days=PRICE_LIFETIME),
        )
        if price
        else None,
    )


@router.get("/ingredients/{key}")
def ingredient(key: str, db: DB, user: Account):
    row = db.get(Ingredient, key)
    if not row:
        raise HTTPException(404, "Ingredient not found.")
    day, city, prices, pantry = profile_context(db, user.id, [key])
    # Recipe names/IDs suffice for ingredient links; loading Recipe objects
    # would eagerly fetch all linked ingredients and cooking equipment.
    recipes = db.execute(
        select(Recipe.id, Recipe.name)
        .where(Recipe.ingredients.any(ingredient_id=key))
        .order_by(Recipe.name)
        .limit(8)
    )
    return {
        **ingredient_view(row, prices, pantry, day, city),
        "pincode": acquisition.settings(db, user.id)["pincode"],
        "recipes": [dict(id=meal.id, name=meal.name) for meal in recipes],
    }


@router.get("/featured")
def featured(db: DB, user: Account):
    """Batch the fixed Today cards through one account-scoped price/pantry lookup."""
    keys = ("banana-kettle-oats", "lemon-chana-chaat", "masoor-dal-and-rice")
    rows = {row.id: row for row in db.scalars(select(Recipe).where(Recipe.id.in_(keys)))}
    saved = saved_keys(db, user.id)
    day, prices, pantry = recipe_context(db, user.id, list(rows.values()))
    return [local_view(rows[key], prices, pantry, saved, day) for key in keys if key in rows]


@router.get("/{key}")
def detail(key: str, db: DB, user: Account):
    saved = saved_keys(db, user.id)
    if key.startswith(("mealdb--", "wikibooks--")):
        return source_view(get_source(db, key), saved, ingredient_lookup(db))
    if key.startswith("personal--"):
        row = db.get(PersonalRecipe, key)
        if row and row.user_id == user.id:
            return personal_view(row, saved)
    elif row := db.get(Recipe, key):
        day, prices, pantry = recipe_context(db, user.id, [row])
        return local_view(row, prices, pantry, saved, day)
    raise HTTPException(404, "Recipe not found.")


@router.post("", status_code=201)
def create_personal(body: PersonalInput, db: DB, user: Account):
    key = f"personal--{uuid4().hex}"
    row = PersonalRecipe(key=key, user_id=user.id, title=body.name, payload=body.model_dump())
    db.add_all([row, SavedRecipe(user_id=user.id, key=key, name=body.name)])
    db.commit()
    return personal_view(row, {key})
