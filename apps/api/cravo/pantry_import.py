"""Review grocery inputs before any account write. Images are never persisted."""

import hashlib
import hmac
import re
from datetime import UTC, date, datetime, time
from decimal import Decimal
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, HTTPException
from pydantic import Field, StringConstraints, model_validator
from sqlalchemy import select

from . import food_graph, inventory, ledger
from .acquisition import aware, settings
from .auth import DB, Account
from .catalogue import image_for
from .config import IST, today
from .models import (
    Expense,
    GroceryVariant,
    Ingredient,
    MealLog,
    PantryBatch,
    PantryImport,
    PantryImportKey,
    PantryMovement,
    ShopQuote,
)
from .profile import require_profile
from .schemas import Input, MealCap

router = APIRouter(prefix="/food/inventory", tags=["Smart pantry"])
Method = Literal["order", "receipt", "photo", "barcode", "manual"]
Unit = Literal["g", "ml", "each"]
Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=150)]
Short = Annotated[str, StringConstraints(strip_whitespace=True, max_length=80)]
Fingerprint = Annotated[str, StringConstraints(pattern=r"^[a-f0-9]{64}$")]
IngredientKey = Annotated[str, StringConstraints(pattern=r"^[a-z0-9-]{1,36}$")]
Barcode = Annotated[str, StringConstraints(pattern=r"^\d{8,14}$")]
Qty = Annotated[int, Field(strict=True, ge=1, le=100_000)]
TextPage = Annotated[str, StringConstraints(max_length=9000)]
ORDER = re.compile(
    r"\b(?:order|invoice|bill|receipt)\s*(?:id|number|no\.?|#)\s*[:#-]?\s*([a-z0-9-]{4,36})\b", re.I
)
ISO_DAY = re.compile(r"\b20\d{2}-\d{2}-\d{2}\b")
LOCAL_DAY = re.compile(r"\b(\d{1,2})[/.\-](\d{1,2})[/.\-](20\d{2})\b")
PRICE = re.compile(
    r"(?:[₹]|\brs\.?|\binr)?\s*(\d{1,3}(?:,\d{2,3})+(?:\.\d{2})?|\d{1,7}\.\d{2}|\d{1,7})\s*$", re.I
)
PRICE_SEPARATE = re.compile(r"(?:₹|\b(?:rs\.?|inr)\s*)|\d+\.\d{2}$|\s{2,}\d+$", re.I)
SUMMARY = re.compile(
    r"^(?:sub\s*total|total|grand total|order total|amount paid|amount due|items total|discount|"
    r"delivery fee|delivery charge|handling fee|packing fee|tax|gst|round off)\b",
    re.I,
)
EXCLUDE_TEXT = re.compile(
    r"^(?:address|phone|mobile|customer|ship to|deliver to|gstin|payment|upi|"
    r"date|time|item\s+(?:qty|description|quantity)|thank you|order\s+(?:id|no|number|status)|"
    r"invoice|bill\s+no|receipt\s+no|cashier|paid by)\b",
    re.I,
)
NOT_PURCHASED = re.compile(
    r"\b(?:cancelled|canceled|refunded|returned|pending payment|your cart|cart subtotal|"
    r"payment failed|not delivered|out for delivery|order placed)\b",
    re.I,
)
KNOWN_STORES = re.compile(
    r"\b(zepto|blinkit|swiggy instamart|instamart|bigbasket|dmart|reliance fresh|jiomart)\b", re.I
)


class PreviewInput(Input):
    method: Literal["order", "receipt"]
    pages: list[TextPage] = Field(min_length=1, max_length=5)
    images: list[Fingerprint] = Field(default_factory=list, max_length=5)


class ReviewedItem(Input):
    name: Name
    classification: Literal["food", "nonfood", "unknown"]
    included: bool = True
    ingredient_id: IngredientKey | None = None
    barcode: Barcode | None = None
    quantity: Qty | None = None
    unit: Unit | None = None
    amount: MealCap | None = None
    expires_on: date | None = None

    @model_validator(mode="after")
    def quantity_needs_unit(self):
        if (self.quantity is None) != (self.unit is None):
            raise ValueError("Enter both a quantity and its unit.")
        return self


class ConfirmInput(Input):
    method: Method
    request_key: UUID
    images: list[Fingerprint] = Field(default_factory=list, max_length=5)
    retailer: Short = ""
    order_id: Short = ""
    purchased_on: date | None = None
    confirmed_purchase: bool = False
    items: list[ReviewedItem] = Field(min_length=1, max_length=50)
    update_pantry: bool = True
    record_expense: bool = False
    expense_amount: MealCap | None = None
    existing_expense_id: Annotated[int, Field(strict=True, gt=0)] | None = None
    separate_payment: bool = False
    use_pack_prices: bool = False

    @model_validator(mode="after")
    def check_actions(self):
        if not self.update_pantry and not self.record_expense and self.existing_expense_id is None:
            raise ValueError("Choose a pantry or expense action.")
        if self.record_expense and (not self.expense_amount or self.existing_expense_id):
            raise ValueError("Confirm a positive expense amount or link an existing expense.")
        if self.purchased_on and self.purchased_on > today():
            raise ValueError("Use today or an earlier purchase date.")
        return self


class BatchUpdate(Input):
    quantity: Annotated[int, Field(strict=True, ge=0, le=100_000)]
    expires_on: date | None = None


def amount(text):
    match = PRICE.search(text)
    if not match:
        return None
    val = int(Decimal(match[1].replace(",", "")) * 100)
    return val if 0 <= val <= 10_000_000 else None


def purchased_date(text):
    match = ISO_DAY.search(text)
    try:
        if match:
            return date.fromisoformat(match[0])
        match = LOCAL_DAY.search(text)
        return date(int(match[3]), int(match[2]), int(match[1])) if match else None
    except ValueError:
        return None


def receipt_line(db, line):
    line = line.strip(" ·-\t")
    if (
        len(line) < 3
        or not re.search(r"[a-z\u0900-\u097f\u0980-\u09ff]", line, re.I)
        or EXCLUDE_TEXT.search(line)
        or SUMMARY.search(line)
        or ORDER.search(line)
        or ISO_DAY.search(line)
        or LOCAL_DAY.search(line)
        or KNOWN_STORES.fullmatch(line)
        or "@" in line
        or re.search(r"\b\d{10}\b", line)
    ):
        return None
    money = PRICE.search(line) if PRICE_SEPARATE.search(line) else None
    label = line[: money.start()].rstrip() if money else line
    label = re.sub(r"^\d{1,2}[.)]\s+", "", label)
    count = re.search(r"\b(\d{1,2})\s*[x×]\s*(?=\d)", label, re.I)
    after = re.search(r"[x×]\s*(\d{1,2})\s*$", label, re.I)
    part = label[: count.start()] + label[count.end() :] if count else label
    if after and not count:
        part = part[: after.start()]
    qty, unit = food_graph.weight(part)
    multiplier = int((count or after)[1]) if count or after else 1
    qty = qty * multiplier if qty and multiplier and qty * multiplier <= 100_000 else None
    name = food_graph.UNIT.sub(" ", part).strip(" -·.:")[:150]
    if not name or not any(c.isalpha() for c in name):
        return None
    if re.search(r"\b(?:cancelled|canceled|returned|refunded)\b", line, re.I):
        state = "unknown"
        qty, unit = None, None
        item = None
        confidence = None
    else:
        item, confidence = food_graph.ingredient_match(db, name, fuzzy=True)
        state = "nonfood" if food_graph.NONFOOD.search(name) else ("food" if item else "unknown")
    if not money and state == "unknown" and qty is None:
        return None
    return dict(
        name=name,
        classification=state,
        included=state == "food",
        ingredient_id=item.id if item else None,
        image=image_for(item.id) if item else None,
        match=item.name if item else None,
        confidence=confidence or "unmatched",
        quantity=qty,
        unit=unit if qty else None,
        amount=amount(money[0]) if money else None,
    )


def fingerprints(user, method, hashes, retailer="", order_id=""):
    values = {"image:" + key for key in hashes}
    if method in {"order", "receipt"} and retailer and order_id:
        values.add("purchase:" + food_graph.words(retailer) + ":" + food_graph.words(order_id))
    return {
        hmac.new(user.password_hash.encode(), value.encode(), hashlib.sha256).hexdigest()
        for value in values
    }


def duplicate(db, user_id, keys):
    if not keys:
        return False
    return (
        db.scalar(
            select(PantryImportKey.import_id)
            .where(PantryImportKey.user_id == user_id, PantryImportKey.fingerprint.in_(keys))
            .limit(1)
        )
        is not None
    )


def view_import(row):
    return dict(
        id=row.id,
        stock_count=row.stock_count,
        food_total=row.food_total,
        expense_id=row.expense_id,
        method=row.method,
        retailer=row.retailer,
        purchased_on=row.purchased_on,
        created_at=aware(row.created_at).astimezone(UTC),
    )


@router.post("/preview")
def preview(body: PreviewInput, db: DB, user: Account):
    text = "\n".join(body.pages)
    source = KNOWN_STORES.search(text)
    retailer = source[0].title() if source else ""
    reference = ORDER.search(text)
    order_id = reference[1] if reference else ""
    day = purchased_date(text)
    totals = {}
    extracted = []
    for page in body.pages:
        part = []
        for line in page.splitlines():
            if summary := SUMMARY.search(line.strip()):
                val = amount(line)
                if val is not None:
                    totals[food_graph.words(summary[0])] = val
            elif entry := receipt_line(db, line):
                part.append(entry)
        # Consecutive screenshots can repeat the last rows of a single purchase.
        if reference:
            overlap = next(
                (
                    size
                    for size in range(min(len(part), len(extracted)), 0, -1)
                    if extracted[-size:] == part[:size]
                ),
                0,
            )
            part = part[overlap:]
        extracted.extend(part)
    marked = bool(NOT_PURCHASED.search(text))
    if marked:
        for row in extracted:
            row["included"] = False
    return dict(
        items=extracted[:50],
        retailer=retailer,
        order_id=order_id,
        purchased_on=day,
        totals=totals,
        needs_purchase_confirmation=True,
        unconfirmed_status=marked,
        existing_import=duplicate(
            db, user.id, fingerprints(user, body.method, body.images, retailer, order_id)
        ),
    )


@router.post("/confirm", status_code=201)
def confirm(body: ConfirmInput, db: DB, user: Account):
    ledger.lock_account(db, user.id)
    request_key = str(body.request_key)
    previous = db.scalar(
        select(PantryImport).where(
            PantryImport.user_id == user.id, PantryImport.request_key == request_key
        )
    )
    if previous:
        return view_import(previous)
    if body.method in {"order", "receipt"} and not body.confirmed_purchase:
        raise HTTPException(422, "Confirm that the items were purchased and kept.")
    keys = fingerprints(user, body.method, body.images, body.retailer, body.order_id)
    if duplicate(db, user.id, keys):
        raise HTTPException(409, "This receipt or order has already been imported.")
    if any(row.included and row.classification == "unknown" for row in body.items):
        raise HTTPException(422, "Mark uncertain items as food or exclude them before confirming.")
    chosen = [row for row in body.items if row.included and row.classification == "food"]
    if any(food_graph.NONFOOD.search(row.name) for row in chosen):
        raise HTTPException(422, "Exclude household products before confirming.")
    if not chosen:
        raise HTTPException(422, "Choose at least one confirmed food item.")
    total = sum(row.amount or 0 for row in chosen)
    if body.update_pantry and any(row.quantity is None for row in chosen):
        raise HTTPException(422, "Confirm a quantity and unit for each food added to your pantry.")
    if body.record_expense and body.expense_amount > total:
        raise HTTPException(
            422, "The expense exceeds reviewed food subtotals. Correct individual food prices first."
        )
    day = body.purchased_on or today()
    paid = None
    if body.existing_expense_id:
        paid = db.scalar(
            ledger.expense_query(user.id).where(
                Expense.id == body.existing_expense_id,
                Expense.category == "Groceries",
                Expense.day == day,
            )
        )
        if not paid:
            raise HTTPException(404, "Choose a grocery expense from the same purchase date.")
        occupied = db.scalar(
            select(PantryImport.id).where(
                PantryImport.user_id == user.id, PantryImport.expense_id == paid.id
            )
        )
        if occupied:
            raise HTTPException(409, "That expense is linked to an earlier import.")
    if body.record_expense:
        budget = ledger.require_budget(db, user.id, day)
        same_purchase = db.scalar(
            ledger.expense_query(user.id)
            .where(
                Expense.day == day,
                Expense.amount == body.expense_amount,
                Expense.category == "Groceries",
            )
            .limit(1)
        )
        if same_purchase and not body.separate_payment:
            raise HTTPException(
                409,
                "A grocery expense of this amount is already recorded for this date. Link it or update pantry only.",
            )
        paid = Expense(
            budget_id=budget.id,
            label=(body.retailer or "Grocery import")[:100],
            category="Groceries",
            amount=body.expense_amount,
            day=day,
            request_key=request_key,
        )
        db.add(paid)
        db.flush()
    entry = PantryImport(
        user_id=user.id,
        request_key=request_key,
        method=body.method,
        retailer=body.retailer,
        purchased_on=body.purchased_on,
        food_total=total,
        stock_count=len(chosen) if body.update_pantry else 0,
        expense_id=paid.id if paid else None,
    )
    db.add(entry)
    db.flush()
    db.add_all(PantryImportKey(user_id=user.id, fingerprint=key, import_id=entry.id) for key in keys)
    if body.use_pack_prices:
        if body.method not in {"receipt", "order"} or not body.retailer or not body.purchased_on:
            raise HTTPException(
                422, "Enter the retailer and actual purchase date to save observed pack prices."
            )
        location = settings(db, user.id)
        city = require_profile(db, user.id)["city"]
        priced = [
            row
            for row in chosen
            if row.ingredient_id and row.unit == "g" and row.quantity and row.amount
        ]
        if not priced:
            raise HTTPException(422, "Review a matched food with a gram quantity and line price first.")
        for row in priced:
            if not db.get(Ingredient, row.ingredient_id):
                raise HTTPException(422, "A reviewed ingredient no longer exists.")
            db.add(
                ShopQuote(
                    user_id=user.id,
                    ingredient_id=row.ingredient_id,
                    channel="local" if body.method == "receipt" else "groceries",
                    vendor=body.retailer[:70],
                    title=row.name[:100],
                    price=row.amount,
                    quantity=row.quantity,
                    fees=None,
                    minimum=0,
                    available=True,
                    city=city,
                    area=location["area"],
                    pincode=location["pincode"],
                    observed_at=datetime.combine(body.purchased_on, time.min, tzinfo=IST),
                    evidence={"kind": "receipt"},
                )
            )
    if body.update_pantry:
        for row in chosen:
            part = db.get(Ingredient, row.ingredient_id) if row.ingredient_id else None
            product = db.get(GroceryVariant, row.barcode) if row.barcode else None
            if row.ingredient_id and not part or row.barcode and not product:
                raise HTTPException(422, "A reviewed ingredient or product no longer exists.")
            batch = PantryBatch(
                user_id=user.id,
                ingredient_id=part.id if part else None,
                barcode=product.barcode if product else None,
                import_id=entry.id,
                name=row.name,
                quantity=row.quantity,
                unit=row.unit,
                expires_on=row.expires_on,
                purchased_on=body.purchased_on,
            )
            db.add(batch)
            db.flush()
            db.add(
                inventory.movement(
                    user.id,
                    name=batch.name,
                    delta=batch.quantity,
                    unit=batch.unit,
                    action="import",
                    batch_id=batch.id,
                    ingredient_id=batch.ingredient_id,
                    expiry=batch.expires_on,
                )
            )
    db.commit()
    return view_import(entry)


def batch_view(row, product=None):
    return dict(
        id=row.id,
        name=row.name,
        ingredient_id=row.ingredient_id,
        barcode=row.barcode,
        quantity=row.quantity,
        unit=row.unit,
        expires_on=row.expires_on,
        purchased_on=row.purchased_on,
        expired=bool(row.expires_on and row.expires_on < today()),
        category=product.product.category if product else food_graph.category(row.name),
        image=product.details.get("image") if product else image_for(row.ingredient_id),
    )


@router.get("")
def stock(db: DB, user: Account):
    rows = db.execute(
        select(PantryBatch, GroceryVariant)
        .outerjoin(GroceryVariant, PantryBatch.barcode == GroceryVariant.barcode)
        .where(PantryBatch.user_id == user.id, PantryBatch.quantity > 0)
        .order_by(PantryBatch.name, PantryBatch.id)
    ).all()
    return [batch_view(row, product) for row, product in rows]


@router.put("/{batch_id}")
def edit_batch(batch_id: int, body: BatchUpdate, db: DB, user: Account):
    ledger.lock_account(db, user.id)
    batch = db.get(PantryBatch, batch_id)
    if not batch or batch.user_id != user.id:
        raise HTTPException(404, "Pantry batch not found.")
    delta = body.quantity - batch.quantity
    batch.quantity, batch.expires_on = body.quantity, body.expires_on
    if delta:
        db.add(
            inventory.movement(
                user.id,
                name=batch.name,
                delta=delta,
                unit=batch.unit,
                action="adjust",
                batch_id=batch.id,
                ingredient_id=batch.ingredient_id,
                expiry=batch.expires_on,
            )
        )
    db.commit()
    return batch_view(batch)


@router.get("/imports")
def history(db: DB, user: Account):
    return [
        view_import(row)
        for row in db.scalars(
            select(PantryImport)
            .where(PantryImport.user_id == user.id)
            .order_by(PantryImport.id.desc())
            .limit(30)
        )
    ]


@router.get("/movements")
def movements(db: DB, user: Account):
    rows = db.scalars(
        select(PantryMovement)
        .where(PantryMovement.user_id == user.id)
        .order_by(PantryMovement.id.desc())
        .limit(60)
    )
    return [
        dict(
            id=row.id,
            name=row.name,
            delta=row.delta,
            unit=row.unit,
            action=row.action,
            meal_log_id=row.meal_log_id,
            reversed=row.reversed,
            created_at=aware(row.created_at).astimezone(UTC),
        )
        for row in rows
    ]


@router.post("/meals/{log_id}/restore")
def restore(log_id: int, db: DB, user: Account):
    ledger.lock_account(db, user.id)
    log = db.get(MealLog, log_id)
    if not log or log.user_id != user.id:
        raise HTTPException(404, "Meal log not found.")
    restored = inventory.restore_meal(db, user.id, log.id)
    db.commit()
    return {"restored": restored}
