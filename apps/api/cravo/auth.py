import hashlib
import secrets
from datetime import timedelta
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pwdlib import PasswordHash
from sqlalchemy import delete, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from . import inventory
from .config import ALLOW_DEMO, PRODUCTION, SessionLocal, today
from .ledger import month
from .models import (
    Budget,
    Expense,
    FoodSettings,
    MealLog,
    Profile,
    Recipe,
    Restriction,
    SessionToken,
    ShopQuote,
    User,
    UserEquipment,
    now,
)
from .phase3_schema import ContextInput
from .recommend import nutrition, nutrition_complete
from .schemas import Credentials

router = APIRouter(prefix="/auth")
COOKIE = "cravo_session"
LIFETIME = timedelta(days=7)
DEMO_LIFETIME = timedelta(hours=24)
password_hash = PasswordHash.recommended()
DUMMY_HASH = password_hash.hash(secrets.token_urlsafe(32))


def database():
    with SessionLocal() as db:
        yield db


DB = Annotated[Session, Depends(database)]


def digest(value):
    return hashlib.sha256(value.encode()).hexdigest()


def current_user(request: Request, db: DB):
    token = request.cookies.get(COOKIE)
    user = None
    if token and len(token) == 43:
        user = db.scalar(
            select(User)
            .join(SessionToken)
            .where(
                SessionToken.digest == digest(token),
                SessionToken.expires > now(),
                or_(User.demo.is_(False), User.created_at > now() - DEMO_LIFETIME),
            )
        )
    if not user:
        raise HTTPException(401, "Sign in to continue.")
    return user


Account = Annotated[User, Depends(current_user)]


def session_response(db, user, request, response):
    token = secrets.token_urlsafe(32)
    previous = request.cookies.get(COOKIE)
    if previous and len(previous) == 43:
        db.execute(delete(SessionToken).where(SessionToken.digest == digest(previous)))
    db.execute(
        delete(SessionToken).where(SessionToken.user_id == user.id, SessionToken.expires <= now())
    )
    lifetime = DEMO_LIFETIME if user.demo else LIFETIME
    db.add(SessionToken(digest=digest(token), user_id=user.id, expires=now() + lifetime))
    db.commit()
    response.set_cookie(
        COOKIE,
        token,
        max_age=int(lifetime.total_seconds()),
        httponly=True,
        secure=PRODUCTION,
        samesite="lax",
    )
    return {"email": user.email, "demo": user.demo}


@router.post("/register", status_code=201)
def register(body: Credentials, request: Request, response: Response, db: DB):
    user = User(email=body.email.casefold(), password_hash=password_hash.hash(body.password))
    db.add(user)
    try:
        db.flush()
    except IntegrityError:
        raise HTTPException(409, "An account already exists for this email.") from None
    return session_response(db, user, request, response)


@router.post("/login")
def login(body: Credentials, request: Request, response: Response, db: DB):
    user = db.scalar(select(User).where(User.email == body.email.casefold(), User.demo.is_(False)))
    valid, updated = password_hash.verify_and_update(
        body.password, user.password_hash if user else DUMMY_HASH
    )
    if not user or not valid:
        raise HTTPException(401, "Check your email and password.")
    if updated:
        user.password_hash = updated
    return session_response(db, user, request, response)


@router.post("/logout", status_code=204)
def logout(request: Request, response: Response, db: DB):
    token = request.cookies.get(COOKIE)
    if token and len(token) == 43:
        db.execute(delete(SessionToken).where(SessionToken.digest == digest(token)))
        db.commit()
    response.delete_cookie(COOKIE, httponly=True, secure=PRODUCTION, samesite="lax")


@router.post("/demo", status_code=201)
def demo(request: Request, response: Response, db: DB):
    if not ALLOW_DEMO:
        raise HTTPException(404, "Demo accounts are not enabled.")
    persona = request.query_params.get("persona", "student")
    personas = {
        "student": ("Aarav", "vegetarian", "balanced", 25, ("kettle", "stove"), (), 300_000, 25_000),
        "hostel": ("Meera", "vegetarian", "balanced", 10, ("kettle",), ("peanut",), 300_000, 5_000),
        "protein": ("Kabir", "eggetarian", "high-protein", 25, ("kettle", "stove"), (), 300_000, 25_000),
        "nonveg": (
            "Rohan",
            "omnivore",
            "balanced",
            30,
            ("kettle", "stove", "thermometer"),
            (),
            250_000,
            18_000,
        ),
        "jain": ("Diya", "jain", "high-fibre", 25, ("kettle", "stove"), (), 350_000, 25_000),
        "busy": ("Ananya", "vegan", "balanced", 10, ("kettle", "microwave"), (), 450_000, 35_000),
    }
    if persona not in personas:
        raise HTTPException(422, "Choose a supported demo profile.")
    name, diet, goal, minutes, equipment, exclusions, allocation, daily_cap = personas[persona]
    if PRODUCTION:
        # A demo is a fresh isolated account, never a shared sign-in. Reclaim
        # expired synthetic demo data only; real accounts are never matched.
        expired_demo_ids = (
            select(User.id)
            .where(User.demo.is_(True), User.created_at <= now() - DEMO_LIFETIME)
            .order_by(User.id)
            .limit(100)
        )
        db.execute(delete(User).where(User.id.in_(expired_demo_ids), User.demo.is_(True)))
    user = User(
        email=f"demo-{secrets.token_hex(12)}@cravo.example",
        password_hash=password_hash.hash(secrets.token_urlsafe(32)),
        demo=True,
    )
    db.add(user)
    db.flush()
    db.add(
        Profile(
            user_id=user.id,
            name=name,
            city="Bengaluru",
            diet=diet,
            goal=goal,
            minutes=minutes,
            daily_calorie_target=2000,  # Illustrative sample target, not a recommendation.
        )
    )
    db.flush()
    # Fixed illustrative shopping area for every isolated demo account.
    # No device location, user address or coordinates are read or stored.
    sample_location = ContextInput(area="Rajarajeshwarinagar", pincode="560098")
    db.add(FoodSettings(user_id=user.id, **sample_location.model_dump()))
    for tool in equipment:
        db.add(UserEquipment(user_id=user.id, equipment_id=tool))
    for exclusion in exclusions:
        db.add(Restriction(user_id=user.id, name=exclusion))
    # Record actual synthetic stock movements before consuming the sample meal.
    # The remaining amounts match the demo pantry that comparisons expect.
    for ingredient, amount in (("oats", 180), ("banana", 320), ("salt", 41)):
        inventory.set_legacy(db, user.id, ingredient, {"grams": amount})
    if persona in {"nonveg", "jain", "busy"}:
        for ingredient, amount in (("rice", 500), ("lentils", 350), ("dates", 150), ("cumin", 50)):
            inventory.set_legacy(db, user.id, ingredient, {"grams": amount})
    db.flush()
    day = today()
    for index, (key, logged_day) in enumerate(
        (
            (
                "date-and-banana-oats" if persona == "busy" else "apple-curd-bowl",
                day - timedelta(days=1),
            ),
            ("banana-kettle-oats", day),
            ("chicken-fried-rice" if persona == "nonveg" else "corn-and-pea-couscous", day),
        )
    ):
        recipe = db.get(Recipe, key)
        if recipe is None:
            continue
        log = MealLog(
            user_id=user.id,
            recipe_id=key,
            recipe=recipe,
            servings=1,
            day=logged_day,
            nutrition=nutrition(recipe),
            nutrition_complete=nutrition_complete(recipe),
            request_key=f"demo-meal-{index}",
        )
        db.add(log)
        db.flush()
        if key == "banana-kettle-oats":
            inventory.consume_meal(db, user.id, recipe, 1, log)

    db.add(
        ShopQuote(
            user_id=user.id,
            channel="nearby",
            vendor="Demo campus canteen",
            title="Sample banana oats bowl",
            recipe_id="banana-kettle-oats",
            price=4200,
            quantity=1,
            fees=0,
            minimum=0,
            minutes=5,
            diet="vegan",
            available=True,
            city="Bengaluru",
            area=sample_location.area,
            pincode=sample_location.pincode,
            observed_at=now(),
        )
    )
    day = today()
    starts, ends = month(day)
    budget = Budget(
        user_id=user.id,
        starts=starts,
        ends=ends,
        allocated=allocation,
        daily_limit=daily_cap,
    )
    db.add(budget)
    db.flush()
    for index, (label, category, amount) in enumerate(
        [
            ("Weekly groceries", "Groceries", 65000),
            ("Campus lunches", "Canteen", 40000),
            ("Dinner with friends", "Eating out", 23000),
        ]
    ):
        db.add(
            Expense(
                budget_id=budget.id,
                label=label,
                category=category,
                amount=amount,
                day=max(starts, day - timedelta(days=index + 1)),
                request_key=f"demo-{index}",
            )
        )
    return session_response(db, user, request, response)
