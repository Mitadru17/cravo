from datetime import date, timedelta
from types import SimpleNamespace
from typing import Annotated, Literal

from fastapi import APIRouter, HTTPException, Query
from sqlalchemy import delete, select

from . import (
    acquisition,
    catalogue,
    checkout,
    discovery,
    food_graph,
    grocery_provider,
    inventory,
    ledger,
    market_prices,
    planning,
)
from .auth import DB, Account
from .config import today
from .models import (
    FoodSettings,
    Ingredient,
    Notice,
    PantryItem,
    PlannedMeal,
    Profile,
    Recipe,
    RecipeIngredient,
    Reminder,
    SavedRecipe,
    ShopQuote,
    now,
)
from .phase3_schema import (
    CheckoutText,
    CompareInput,
    ContextInput,
    PantryInput,
    PlanInput,
    ReminderInput,
    ShopQuoteInput,
    Slot,
)
from .profile import require_profile
from .recommend import IMAGES

router = APIRouter(prefix="/food", tags=["Food intelligence"])


def recipe_or_404(db, recipe_id):
    recipe = db.get(Recipe, recipe_id)
    if not recipe:
        raise HTTPException(404, "Recipe not found.")
    return recipe


def owned(db, model, user_id, object_id):
    row = db.scalar(select(model).where(model.user_id == user_id, model.id == object_id))
    if not row:
        raise HTTPException(404, "Item not found.")
    return row


@router.get("/context")
def get_context(db: DB, user: Account):
    return acquisition.settings(db, user.id)


@router.put("/context")
def save_context(body: ContextInput, db: DB, user: Account):
    ledger.lock_account(db, user.id)
    row = db.get(FoodSettings, user.id)
    if row and (row.area, row.pincode) != (body.area, body.pincode):
        row.location = None
    db.merge(FoodSettings(user_id=user.id, **body.model_dump()))
    db.commit()
    return body


@router.get("/ingredients")
def ingredients(db: DB, user: Account):
    return [
        {"id": row.id, "name": row.name}
        for row in db.scalars(
            select(Ingredient)
            .where(Ingredient.id.in_(select(RecipeIngredient.ingredient_id)))
            .order_by(Ingredient.name)
        )
    ]


@router.get("/pantry")
def pantry(db: DB, user: Account):
    rows = db.execute(
        select(PantryItem, Ingredient.name)
        .join(Ingredient)
        .where(PantryItem.user_id == user.id)
        .order_by(Ingredient.name)
    ).all()
    return [
        dict(
            id=row.ingredient_id,
            name=name,
            image=catalogue.image_for(row.ingredient_id),
            category=food_graph.category(name),
            grams=row.grams,
            expires_on=row.expires_on,
            expired=bool(row.expires_on and row.expires_on < today()),
        )
        for row, name in rows
    ]


@router.put("/pantry/{ingredient_id}")
def set_pantry(ingredient_id: str, body: PantryInput, db: DB, user: Account):
    if not db.get(Ingredient, ingredient_id):
        raise HTTPException(404, "Ingredient not found.")
    ledger.lock_account(db, user.id)
    inventory.set_legacy(db, user.id, ingredient_id, body.model_dump())
    db.commit()
    return {"id": ingredient_id}


@router.delete("/pantry/{ingredient_id}", status_code=204)
def remove_pantry(ingredient_id: str, db: DB, user: Account):
    ledger.lock_account(db, user.id)
    inventory.set_legacy(db, user.id, ingredient_id, None)
    db.commit()


@router.get("/quotes")
def quotes(db: DB, user: Account):
    rows = db.scalars(
        select(ShopQuote)
        .where(ShopQuote.user_id == user.id)
        .order_by(ShopQuote.observed_at.desc(), ShopQuote.id.desc())
        .limit(200)
    )
    instant = now()
    return [
        {**acquisition.amount_view(row), "fresh": acquisition.is_fresh(row, instant)} for row in rows
    ]


@router.post("/quotes", status_code=201)
def create_quote(body: ShopQuoteInput, db: DB, user: Account):
    profile = require_profile(db, user.id)
    context = acquisition.settings(db, user.id)
    if body.recipe_id:
        recipe_or_404(db, body.recipe_id)
    if body.ingredient_id and not db.get(Ingredient, body.ingredient_id):
        raise HTTPException(404, "Ingredient not found.")
    quote = ShopQuote(
        **body.model_dump(exclude={"url"}),
        url=str(body.url) if body.url else None,
        user_id=user.id,
        city=profile["city"],
        area=context["area"],
        pincode=context["pincode"],
    )
    db.add(quote)
    db.commit()
    return acquisition.amount_view(quote)


@router.post("/quotes/preview")
def preview_checkout(body: CheckoutText, user: Account):
    return checkout.preview(body.text)


@router.delete("/quotes/{quote_id}", status_code=204)
def remove_quote(quote_id: int, db: DB, user: Account):
    db.delete(owned(db, ShopQuote, user.id, quote_id))
    db.commit()


@router.post("/compare")
def compare_food(body: CompareInput, db: DB, user: Account):
    profile = require_profile(db, user.id)
    balance = ledger.summarize(db, ledger.period_for(db, user.id, today()))
    if body.context:
        profile = {**profile, "exclusions": profile["exclusions"] + body.context.avoid}
    recipe = recipe_or_404(db, body.recipe_id)
    context = body.context.model_dump() if body.context else None
    result = acquisition.compare(db, user.id, profile, recipe, body, balance, current_context=context)
    if body.refresh_prices and any(part["missing"] for part in result["ingredients"]):
        status = acquisition.refresh_shelf(db, result["ingredients"], result["location"]["pincode"])
        try:
            market_prices.refresh_retail(db, profile["city"])
        except HTTPException:
            status.append("Open Prices did not respond. Saved market observations remain available.")
        result = acquisition.compare(
            db, user.id, profile, recipe, body, balance, current_context=context
        )
        result["price_status"] = status
    return result


@router.get("/packs")
def online_packs(db: DB, user: Account, q: Annotated[str, Query(min_length=1, max_length=80)]):
    pincode = acquisition.settings(db, user.id)["pincode"]
    if not q.strip():
        raise HTTPException(422, "Enter a product or ingredient name.")
    return food_graph.remember_retail(db, grocery_provider.search_packs(q.strip(), pincode), pincode)


@router.get("/discover")
def discover_food(
    db: DB,
    user: Account,
    q: Annotated[str, Query(min_length=1, max_length=80)],
    kind: Literal["name", "ingredient", "cuisine"] = "name",
):
    return discovery.discover(q, kind)


@router.get("/discover/{identifier}")
def discovered_recipe(identifier: str, db: DB, user: Account):
    return discovery.external_recipe(identifier)


@router.get("/videos/{recipe_id}")
def recipe_videos(
    recipe_id: str,
    db: DB,
    user: Account,
    language: Literal["auto", "en", "hi", "kn", "ta", "te", "mr", "bn"] = "auto",
):
    if language == "auto":
        profile = db.get(Profile, user.id)
        language = discovery.CITY_VIDEO_LANGUAGE.get(profile.city.casefold(), "hi") if profile else "hi"
    if recipe_id.startswith(("mealdb--", "personal--", "wikibooks--")):
        item = catalogue.detail(recipe_id, db, user)
        recipe = SimpleNamespace(id=recipe_id, name=item["name"], equipment=None)
        return discovery.videos(recipe, language, item["video"])
    return discovery.videos(recipe_or_404(db, recipe_id), language)


@router.get("/saved")
def saved(db: DB, user: Account):
    return [
        {"key": row.key, "name": row.name}
        for row in db.scalars(
            select(SavedRecipe).where(SavedRecipe.user_id == user.id).order_by(SavedRecipe.name)
        )
    ]


@router.put("/saved/{key}")
def save_recipe(key: str, db: DB, user: Account):
    existing = db.get(SavedRecipe, (user.id, key))
    if existing:
        return {"key": existing.key, "name": existing.name}
    name = catalogue.detail(key, db, user)["name"]
    ledger.lock_account(db, user.id)
    db.merge(SavedRecipe(user_id=user.id, key=key, name=name))
    db.commit()
    return {"key": key, "name": name}


@router.delete("/saved/{key}", status_code=204)
def remove_saved(key: str, db: DB, user: Account):
    ledger.lock_account(db, user.id)
    db.execute(delete(SavedRecipe).where(SavedRecipe.user_id == user.id, SavedRecipe.key == key))
    db.commit()


@router.get("/plan")
def plan(db: DB, user: Account, start: date | None = None, days: Annotated[int, Query(ge=1, le=31)] = 7):
    start = start or today()
    end = start + timedelta(days=days - 1)
    meals = []
    shopping = {}
    stock = inventory.portions(db, user.id)
    rows = db.execute(
        select(PlannedMeal, Recipe)
        .join(Recipe)
        .where(PlannedMeal.user_id == user.id, PlannedMeal.day >= start, PlannedMeal.day <= end)
        .order_by(PlannedMeal.day, PlannedMeal.slot)
    )
    for row, recipe in rows:
        meals.append(
            dict(
                day=row.day,
                slot=row.slot,
                recipe_id=row.recipe_id,
                name=recipe.name,
                servings=row.servings,
                locked=row.locked,
                image=f"/food/{recipe.id}.webp" if recipe.id in IMAGES else None,
            )
        )
        for part in recipe.ingredients:
            key = part.ingredient_id
            total = shopping.setdefault(
                key, {"id": key, "name": part.ingredient.name, "grams": 0, "missing": 0}
            )
            grams = acquisition.ceil_div(part.grams * row.servings, recipe.servings)
            usable = sum(
                used for _, used in inventory.consume_from(stock, key, grams, max(row.day, today()))
            )
            total["grams"] += grams
            total["missing"] += grams - usable
    return dict(start=start, end=end, meals=meals, shopping=list(shopping.values()))


@router.put("/plan/{day}/{slot}")
def set_plan(day: date, slot: Slot, body: PlanInput, db: DB, user: Account):
    if not today() - timedelta(days=6) <= day <= today() + timedelta(days=365):
        raise HTTPException(422, "Choose a date within the planning horizon.")
    recipe_or_404(db, body.recipe_id)
    ledger.lock_account(db, user.id)
    previous = db.get(PlannedMeal, (user.id, day, slot))
    if previous and previous.locked:
        raise HTTPException(409, "Unlock this planned meal before replacing it.")
    db.merge(PlannedMeal(user_id=user.id, day=day, slot=slot, **body.model_dump()))
    db.commit()
    return {"day": day, "slot": slot}


@router.delete("/plan/{day}/{slot}", status_code=204)
def remove_plan(day: date, slot: Slot, db: DB, user: Account):
    ledger.lock_account(db, user.id)
    previous = db.get(PlannedMeal, (user.id, day, slot))
    if previous and previous.locked:
        raise HTTPException(409, "Unlock this planned meal before removing it.")
    db.execute(
        delete(PlannedMeal).where(
            PlannedMeal.user_id == user.id, PlannedMeal.day == day, PlannedMeal.slot == slot
        )
    )
    db.commit()


def reminder_view(row):
    return dict(
        id=row.id,
        label=row.label,
        time=row.time,
        category=row.category,
        enabled=row.enabled,
        snooze_until=acquisition.aware(row.snooze_until) if row.snooze_until else None,
    )


@router.get("/reminders")
def get_reminders(db: DB, user: Account):
    return [
        reminder_view(row)
        for row in db.scalars(
            select(Reminder).where(Reminder.user_id == user.id).order_by(Reminder.time, Reminder.id)
        )
    ]


@router.post("/reminders", status_code=201)
def create_reminder(body: ReminderInput, db: DB, user: Account):
    ledger.lock_account(db, user.id)
    if len(get_reminders(db, user)) >= 12:
        raise HTTPException(409, "You can set up to twelve daily reminders.")
    row = Reminder(user_id=user.id, **body.model_dump())
    db.add(row)
    db.commit()
    return reminder_view(row)


@router.put("/reminders/{reminder_id}")
def update_reminder(reminder_id: int, body: ReminderInput, db: DB, user: Account):
    ledger.lock_account(db, user.id)
    row = owned(db, Reminder, user.id, reminder_id)
    for field, value in body.model_dump().items():
        setattr(row, field, value)
    if not row.enabled:
        row.snooze_until = None
    db.commit()
    return reminder_view(row)


@router.post("/reminders/{reminder_id}/snooze")
def snooze_reminder(reminder_id: int, db: DB, user: Account):
    ledger.lock_account(db, user.id)
    row = owned(db, Reminder, user.id, reminder_id)
    if not row.enabled:
        raise HTTPException(409, "Enable this reminder before snoozing it.")
    row.snooze_until = now() + timedelta(minutes=30)
    db.commit()
    return reminder_view(row)


@router.delete("/reminders/{reminder_id}", status_code=204)
def remove_reminder(reminder_id: int, db: DB, user: Account):
    ledger.lock_account(db, user.id)
    db.delete(owned(db, Reminder, user.id, reminder_id))
    db.commit()


@router.get("/notices")
def get_notices(db: DB, user: Account):
    return [
        dict(
            key=row.key,
            title=row.title,
            path=row.path,
            read=row.read,
            occurred_at=acquisition.aware(row.occurred_at),
        )
        for row in db.scalars(
            select(Notice).where(Notice.user_id == user.id).order_by(Notice.occurred_at.desc()).limit(50)
        )
    ]


@router.post("/notices/refresh")
def refresh_notices(db: DB, user: Account):
    ledger.lock_account(db, user.id)
    opening = ledger.summarize(db, ledger.period_for(db, user.id, today()))
    context = acquisition.settings(db, user.id)
    instant = now()
    db.add_all(planning.due_notices(db, user.id, context, instant, opening))
    db.commit()
    return {
        "notices": get_notices(db, user),
        "delivery_enabled": planning.delivery_allowed(context, instant),
    }


@router.put("/notices/{key}/read", status_code=204)
def read_notice(key: str, db: DB, user: Account):
    row = db.get(Notice, (user.id, key))
    if not row:
        raise HTTPException(404, "Notice not found.")
    row.read = True
    db.commit()
