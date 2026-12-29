"""Build and confirm multi-day drafts against chronological usable pantry quantities."""

from collections import defaultdict
from datetime import UTC, date, datetime, time, timedelta
from hashlib import sha256
from typing import Annotated, Literal
from zoneinfo import ZoneInfo

from fastapi import APIRouter, HTTPException, Query, Response
from pydantic import Field
from sqlalchemy import select

from . import inventory, ledger
from .auth import DB, Account
from .config import today
from .models import PlannedMeal, Recipe
from .phase3_schema import Servings, Slot, Slug
from .profile import require_profile
from .recommend import KNOWN_GROUPS, diet_matches, matches, normalize, recipe_view, regional_prices
from .schemas import Input, MealCap
from .taste import affinity, preferences

router = APIRouter(prefix="/food/planning", tags=["Meal planning"])


class DraftInput(Input):
    start: date
    days: int = Field(1, strict=True, ge=1, le=31)
    until_reset: bool = False
    slot: Literal["all", "breakfast", "lunch", "dinner"] = "dinner"
    servings: Servings = 1
    mode: Literal["pantry", "budget", "nutrition"] = "pantry"
    cap: MealCap | None = None
    replace: bool = False


class Placement(Input):
    day: date
    recipe_id: Slug
    slot: Slot | None = None


class ApplyInput(DraftInput):
    accepted: list[Placement] = Field(min_length=1, max_length=93)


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
    # Grocery-budget plans honor one exact budget period; an overlong draft is
    # shortened, explicitly disclosed in preview, rather than unexpectedly failing.
    adjusted = bool(allowed and allowed["days"] < days and body.mode == "budget")
    if adjusted:
        days = allowed["days"]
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
        if diet_matches(meal, profile["diet"])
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
    retained = []
    skipped_slots = []
    slots = ("breakfast", "lunch", "dinner") if body.slot == "all" else (body.slot,)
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
        # Reserve retained/locked existing meals before allocating new suggestions.
        for (settled_day, slot), row in existing.items():
            if settled_day == day and (slot not in slots or row.locked or not body.replace):
                consume(by_id[row.recipe_id], row.servings, day)
                repeats[row.recipe_id] += 1
                if slot in slots:
                    retained.append(
                        dict(
                            day=day,
                            slot=slot,
                            recipe_id=row.recipe_id,
                            name=by_id[row.recipe_id].name,
                            locked=row.locked,
                        )
                    )
        for slot in slots:
            owned = existing.get((day, slot))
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
                # Prefer breakfast-tagged dishes in the morning and heartier
                # lunch/dinner dishes later; never override dietary/equipment checks.
                tags = set(recipe.tags)
                fit = (
                    0
                    if (
                        ("breakfast" in tags)
                        if slot == "breakfast"
                        else bool(tags & {"lunch", "dinner"})
                    )
                    else 1
                )
                rank = (
                    (
                        fit,
                        -(meal["nutrition"][nutrient]) + repeats[recipe.id] * 6,
                        cost or 0,
                        -affinity(taste, meal),
                    )
                    if body.mode == "nutrition"
                    else (
                        fit,
                        repeats[recipe.id],
                        cost or 0,
                        -affinity(taste, meal),
                        -meal["nutrition"][nutrient],
                    )
                )
                candidates.append((rank, recipe, meal, cost))
            if not candidates:
                skipped.append(day)
                skipped_slots.append(dict(day=day, slot=slot))
                continue
            _, recipe, meal, cost = min(
                candidates, key=lambda candidate: (candidate[0], candidate[1].id)
            )
            consume(recipe, body.servings, day)
            repeats[recipe.id] += 1
            picks.append(
                dict(
                    day=day,
                    slot=slot,
                    recipe_id=recipe.id,
                    name=recipe.name,
                    image=meal["image"],
                    minutes=recipe.minutes,
                    cost=cost,
                    nutrition=meal["nutrition"],
                    nutrition_complete=meal["nutrition_complete"],
                )
            )
    names = {
        part.ingredient_id: part.ingredient.name for recipe in catalog for part in recipe.ingredients
    }
    return dict(
        meals=picks,
        skipped=sorted(set(skipped)),
        skipped_slots=skipped_slots,
        retained=retained,
        range_adjusted=adjusted,
        budget_period={"starts": budget.starts, "ends": budget.ends} if budget else None,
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
    values = {(row["day"], row["slot"], row["recipe_id"]) for row in current["meals"]}
    if body.slot == "all" and any(row.slot is None for row in body.accepted):
        raise HTTPException(422, "Include the meal slot for every meal in a full-day plan.")
    accepted = {(row.day, row.slot or body.slot, row.recipe_id) for row in body.accepted}
    if len(accepted) != len(body.accepted) or values != accepted:
        raise HTTPException(409, "Your pantry or plan changed. Review a fresh plan before saving.")
    for day, slot, key in sorted(accepted):
        db.merge(PlannedMeal(user_id=user.id, day=day, slot=slot, recipe_id=key, servings=body.servings))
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


def ical_text(value):
    return (
        str(value)
        .replace("\\", "\\\\")
        .replace("\r\n", "\n")
        .replace("\r", "\n")
        .replace("\n", "\\n")
        .replace(";", "\\;")
        .replace(",", "\\,")
    )


def ical_fold(line):
    # RFC 5545: fold at UTF-8 character boundaries within 75 octets.
    parts, chunk, size = [], "", 0
    for char in line:
        width = len(char.encode("utf-8"))
        if size + width > 75:
            parts.append(chunk)
            chunk, size = " ", 1
        chunk += char
        size += width
    return "\r\n".join([*parts, chunk])


@router.get("/calendar.ics")
def calendar_export(
    db: DB, user: Account, start: date | None = None, days: Annotated[int, Query(ge=1, le=31)] = 7
):
    start = start or today()
    end = start + timedelta(days=days - 1)
    meals = db.execute(
        select(PlannedMeal, Recipe)
        .join(Recipe)
        .where(PlannedMeal.user_id == user.id, PlannedMeal.day.between(start, end))
        .order_by(PlannedMeal.day, PlannedMeal.slot)
    )
    times = {"breakfast": time(8), "lunch": time(13), "dinner": time(20)}
    stamp = datetime.now(UTC).strftime("%Y%m%dT%H%M%SZ")
    lines = [
        "BEGIN:VCALENDAR",
        "VERSION:2.0",
        "PRODID:-//Cravo//Meal planner//EN",
        "CALSCALE:GREGORIAN",
        "METHOD:PUBLISH",
        "X-WR-CALNAME:Cravo meal plan",
    ]
    for row, recipe in meals:
        begins = datetime.combine(row.day, times[row.slot], ZoneInfo("Asia/Kolkata")).astimezone(UTC)
        finishes = begins + timedelta(minutes=max(recipe.minutes, 15))
        uid = sha256(f"{user.id}:{row.day}:{row.slot}:cravo".encode()).hexdigest()
        lines.extend(
            [
                "BEGIN:VEVENT",
                f"UID:{uid}@cravo.local",
                f"DTSTAMP:{stamp}",
                f"DTSTART:{begins:%Y%m%dT%H%M%SZ}",
                f"DTEND:{finishes:%Y%m%dT%H%M%SZ}",
                "SUMMARY:" + ical_text(f"{row.slot.title()}: {recipe.name}"),
                "DESCRIPTION:" + ical_text(f"{row.servings} serving(s). Planned in Cravo. Time is IST."),
                "BEGIN:VALARM",
                "TRIGGER:-PT15M",
                "ACTION:DISPLAY",
                "DESCRIPTION:Meal reminder",
                "END:VALARM",
                "END:VEVENT",
            ]
        )
    lines.append("END:VCALENDAR")
    return Response(
        "\r\n".join(ical_fold(line) for line in lines) + "\r\n",
        media_type="text/calendar; charset=utf-8",
        headers={
            "Content-Disposition": 'attachment; filename="cravo-meal-plan.ics"',
            "Cache-Control": "private, no-store",
        },
    )
