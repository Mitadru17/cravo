"""Build and confirm multi-day drafts against chronological usable pantry quantities."""

from collections import defaultdict
from datetime import date, timedelta
from typing import Literal

from fastapi import APIRouter, HTTPException
from pydantic import Field
from sqlalchemy import select

from . import inventory, ledger
from .auth import DB, Account
from .config import today
from .models import PlannedMeal, Recipe
from .phase3_schema import Servings, Slot, Slug
from .profile import require_profile
from .recommend import DIET_ORDER, KNOWN_GROUPS, matches, normalize, recipe_view, regional_prices
from .schemas import Input, MealCap
from .taste import affinity, preferences

router = APIRouter(prefix="/food/planning", tags=["Meal planning"])


class DraftInput(Input):
    start: date
    days: int = Field(1, strict=True, ge=1, le=31)
    until_reset: bool = False
    slot: Slot = "dinner"
    servings: Servings = 1
    mode: Literal["pantry", "budget", "nutrition"] = "pantry"
    cap: MealCap | None = None
    replace: bool = False


class Placement(Input):
    day: date
    recipe_id: Slug


class ApplyInput(DraftInput):
    accepted: list[Placement] = Field(min_length=1, max_length=31)


class LockInput(Input):
    locked: bool


class MoveInput(Input):
    day: date
    slot: Slot


def horizon(day):
    if not today() <= day <= today() + timedelta(days=365):
        raise HTTPException(422, "Choose a date from today through the next year.")


def required(recipe, servings):
    return {
        part.ingredient_id: (part.grams * servings + recipe.servings - 1) // recipe.servings
        for part in recipe.ingredients
    }


def build(db, user, body):
    horizon(body.start)
    profile = require_profile(db, user.id)
    budget = ledger.period_for(db, user.id, body.start)
    allowed = ledger.summarize(db, budget, body.start)
    days = min(31, (budget.ends - body.start).days + 1) if body.until_reset and budget else body.days
    if body.until_reset and not budget:
        raise HTTPException(422, "Set a food budget before planning to its reset date.")
    if allowed and allowed["days"] < days and body.mode == "budget":
        raise HTTPException(422, "Choose a range within the current budget period.")
    end = body.start + timedelta(days=days - 1)
    horizon(end)
    caps = [
        limit
        for limit in (body.cap, max(0, allowed["remaining"]) if allowed else None)
        if limit is not None
    ]
    cap = min(caps) if caps else None
    if body.mode == "budget" and cap is None:
        raise HTTPException(422, "Enter a grocery spending cap for this plan.")
    prices = regional_prices(db, profile["city"], today())
    catalog = db.scalars(select(Recipe).order_by(Recipe.id)).all()
    meals = [(row, recipe_view(row, prices, today())) for row in catalog]
    exclusions = {normalize(value) for value in profile["exclusions"]}
    unknown = any(
        tag not in KNOWN_GROUPS
        and not any(matches(part, tag) for _, meal in meals for part in meal["ingredients"])
        for tag in exclusions
    )
    tools = set(profile["equipment"])
    options = [
        (recipe, meal)
        for recipe, meal in meals
        if DIET_ORDER[recipe.diet] <= DIET_ORDER[profile["diet"]]
        and recipe.minutes <= profile["minutes"]
        and set(meal["equipment"]) <= tools
        and not (
            exclusions
            and (
                unknown
                or any(
                    not part["known"] or any(matches(part, value) for value in exclusions)
                    for part in meal["ingredients"]
                )
            )
        )
    ]
    by_id = {recipe.id: recipe for recipe in catalog}
    existing = {
        (row.day, row.slot): row
        for row in db.scalars(
            select(PlannedMeal).where(
                PlannedMeal.user_id == user.id, PlannedMeal.day.between(body.start, end)
            )
        )
    }
    stock = inventory.portions(db, user.id)
    shopping = defaultdict(int)
    picks = []
    skipped = []
    assumed_cost = 0
    known = True
    repeats = defaultdict(int)
    taste = preferences(db, user.id)
    nutrient = "protein" if profile["goal"] == "high-protein" else "fibre"

    def remaining(day):
        available = defaultdict(int)
        for row in stock:
            if not row.expiry or row.expiry >= day:
                available[row.key] += row.quantity
        return available

    def consume(recipe, servings, day):
        nonlocal assumed_cost, known
        for key, grams in required(recipe, servings).items():
            missing = grams - sum(used for _, used in inventory.consume_from(stock, key, grams, day))
            if not missing:
                continue
            shopping[key] += missing
            price = prices.get(key)
            if price and (today() - price.observed_on).days <= 180:
                assumed_cost += (price.paise_per_kg * missing + 999) // 1000
            else:
                known = False

    for offset in range(days):
        day = body.start + timedelta(days=offset)
        owned = existing.get((day, body.slot))
        for (settled_day, slot), row in existing.items():
            if settled_day == day and (slot != body.slot or row.locked or not body.replace):
                consume(by_id[row.recipe_id], row.servings, day)
                repeats[row.recipe_id] += 1
        if owned and (owned.locked or not body.replace):
            continue
        available = remaining(day)
        candidates = []
        for recipe, meal in options:
            needs = {
                key: max(0, grams - available[key])
                for key, grams in required(recipe, body.servings).items()
            }
            lacks = {key: grams for key, grams in needs.items() if grams}
            if "cooked-rice" in lacks or body.mode == "pantry" and lacks:
                continue
            cost = 0
            for key, grams in lacks.items():
                price = prices.get(key)
                if not price or (today() - price.observed_on).days > 180:
                    cost = None
                    break
                cost += (price.paise_per_kg * grams + 999) // 1000
            if body.mode == "budget" and (not known or cost is None or assumed_cost + cost > cap):
                continue
            rank = (
                (
                    -(meal["nutrition"][nutrient]) + repeats[recipe.id] * 6,
                    cost or 0,
                    -affinity(taste, meal),
                )
                if body.mode == "nutrition"
                else (
                    repeats[recipe.id],
                    cost or 0,
                    -affinity(taste, meal),
                    -meal["nutrition"][nutrient],
                )
            )
            candidates.append((rank, recipe, meal, cost))
        if not candidates:
            skipped.append(day)
            continue
        _, recipe, meal, cost = min(candidates, key=lambda candidate: (candidate[0], candidate[1].id))
        consume(recipe, body.servings, day)
        repeats[recipe.id] += 1
        picks.append(
            dict(
                day=day,
                recipe_id=recipe.id,
                name=recipe.name,
                image=meal["image"],
                minutes=recipe.minutes,
                cost=cost,
                nutrition=meal["nutrition"],
            )
        )
    names = {
        part.ingredient_id: part.ingredient.name for recipe in catalog for part in recipe.ingredients
    }
    return dict(
        meals=picks,
        skipped=skipped,
        end=end,
        cap=cap,
        loose_estimate=assumed_cost if known else None,
        shopping=[
            {"id": key, "name": names[key], "missing": grams} for key, grams in sorted(shopping.items())
        ],
    )


@router.post("/preview")
def preview(body: DraftInput, db: DB, user: Account):
    return build(db, user, body)


@router.post("/confirm")
def confirm(body: ApplyInput, db: DB, user: Account):
    ledger.lock_account(db, user.id)
    current = build(db, user, body)
    values = {(row["day"], row["recipe_id"]) for row in current["meals"]}
    accepted = {(row.day, row.recipe_id) for row in body.accepted}
    if values != accepted:
        raise HTTPException(409, "Your pantry or plan changed. Review a fresh plan before saving.")
    for day, key in sorted(accepted):
        db.merge(
            PlannedMeal(user_id=user.id, day=day, slot=body.slot, recipe_id=key, servings=body.servings)
        )
    db.commit()
    return {"count": len(accepted)}


@router.put("/{day}/{slot}/lock")
def lock(day: date, slot: Slot, body: LockInput, db: DB, user: Account):
    ledger.lock_account(db, user.id)
    row = db.get(PlannedMeal, (user.id, day, slot))
    if not row:
        raise HTTPException(404, "Planned meal not found.")
    row.locked = body.locked
    db.commit()
    return {"locked": row.locked}


@router.post("/{day}/{slot}/move")
def move(day: date, slot: Slot, body: MoveInput, db: DB, user: Account):
    horizon(body.day)
    ledger.lock_account(db, user.id)
    row = db.get(PlannedMeal, (user.id, day, slot))
    if not row:
        raise HTTPException(404, "Planned meal not found.")
    if row.locked or db.get(PlannedMeal, (user.id, body.day, body.slot)):
        raise HTTPException(409, "Unlock the meal and choose an empty slot.")
    db.add(
        PlannedMeal(
            user_id=user.id, day=body.day, slot=body.slot, recipe_id=row.recipe_id, servings=row.servings
        )
    )
    db.delete(row)
    db.commit()
    return {"day": body.day, "slot": body.slot}
