"""Quantity and expiry rules shared by cooking, planning and pantry reads."""

from collections import defaultdict
from dataclasses import dataclass
from datetime import date

from sqlalchemy import select

from .models import Ingredient, PantryBatch, PantryItem, PantryMovement


@dataclass
class ServingStock:
    key: str
    quantity: int
    expiry: date | None
    row: PantryBatch | PantryItem


def portions(db, user_id):
    legacy = db.scalars(select(PantryItem).where(PantryItem.user_id == user_id)).all()
    batches = db.scalars(
        select(PantryBatch).where(
            PantryBatch.user_id == user_id,
            PantryBatch.unit == "g",
            PantryBatch.quantity > 0,
            PantryBatch.ingredient_id.is_not(None),
        )
    ).all()
    amounts = [ServingStock(row.ingredient_id, row.grams, row.expires_on, row) for row in legacy]
    amounts.extend(ServingStock(row.ingredient_id, row.quantity, row.expires_on, row) for row in batches)
    return sorted(amounts, key=lambda row: (row.expiry or date.max, isinstance(row.row, PantryItem)))


def totals(db, user_id, day):
    stock = defaultdict(int)
    for row in portions(db, user_id):
        if row.expiry is None or row.expiry >= day:
            stock[row.key] += row.quantity
    return dict(stock)


def consume_from(portions, key, grams, day):
    for entry in portions:
        if grams == 0:
            return
        if entry.key != key or entry.quantity == 0 or (entry.expiry and entry.expiry < day):
            continue
        used = min(grams, entry.quantity)
        entry.quantity -= used
        grams -= used
        yield entry, used


def movement(
    user_id, *, name, delta, unit, action, ingredient_id=None, batch_id=None, entry=None, expiry=None
):
    return PantryMovement(
        user_id=user_id,
        name=name,
        delta=delta,
        unit=unit,
        action=action,
        ingredient_id=ingredient_id,
        batch_id=batch_id,
        meal_log_id=entry,
        expires_on=expiry,
    )


def consume_meal(db, user_id, recipe, servings, log):
    stock = portions(db, user_id)
    for part in recipe.ingredients:
        grams = (part.grams * servings + recipe.servings - 1) // recipe.servings
        for entry, used in consume_from(stock, part.ingredient_id, grams, log.day):
            item = entry.row
            if isinstance(item, PantryBatch):
                item.quantity = entry.quantity
                batch_id = item.id
            else:
                batch_id = None
                if entry.quantity:
                    item.grams = entry.quantity
                else:
                    db.delete(item)
            db.add(
                movement(
                    user_id,
                    ingredient_id=part.ingredient_id,
                    name=part.ingredient.name,
                    entry=log.id,
                    batch_id=batch_id,
                    delta=-used,
                    unit="g",
                    action="cook",
                    expiry=entry.expiry,
                )
            )


def restore_meal(db, user_id, log_id):
    rows = db.scalars(
        select(PantryMovement).where(
            PantryMovement.user_id == user_id,
            PantryMovement.meal_log_id == log_id,
            PantryMovement.action == "cook",
            PantryMovement.reversed.is_(False),
        )
    ).all()
    for row in rows:
        batch = db.get(PantryBatch, row.batch_id) if row.batch_id else None
        if batch is not None and batch.expires_on == row.expires_on:
            batch.quantity -= row.delta
        else:
            batch = PantryBatch(
                user_id=user_id,
                ingredient_id=row.ingredient_id,
                name=row.name,
                quantity=-row.delta,
                unit="g",
                expires_on=row.expires_on,
            )
            db.add(batch)
            db.flush()
        row.reversed = True
        db.add(
            movement(
                user_id,
                ingredient_id=row.ingredient_id,
                name=row.name,
                batch_id=batch.id,
                entry=log_id,
                delta=-row.delta,
                unit="g",
                action="restore",
                expiry=row.expires_on,
            )
        )
    return len(rows)


def set_legacy(db, user_id, ingredient_id, values):
    item = db.get(PantryItem, (user_id, ingredient_id))
    before = item.grams if item else 0
    if values:
        db.merge(PantryItem(user_id=user_id, ingredient_id=ingredient_id, **values))
    elif item:
        db.delete(item)
    change = (values["grams"] if values else 0) - before
    if change:
        name = db.get(Ingredient, ingredient_id).name
        db.add(
            movement(
                user_id, ingredient_id=ingredient_id, name=name, delta=change, unit="g", action="adjust"
            )
        )
