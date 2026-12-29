from datetime import UTC, timedelta
from threading import Lock
from time import monotonic
from typing import Literal

from fastapi import FastAPI, HTTPException
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import delete, select

from . import (
    auth,
    catalogue,
    commerce,
    companion,
    food_graph,
    grocery_vision,
    intent,
    inventory,
    ledger,
    location,
    meal_plans,
    pantry_import,
    swiggy,
    taste,
)
from .auth import DB, Account
from .config import OFFLINE, ORIGINS, PRODUCTION, today
from .models import (
    AssistantExchange,
    CheckIn,
    Expense,
    Feedback,
    FoodSettings,
    Ingredient,
    MealLog,
    Profile,
    Recipe,
    RecipeIngredient,
    Restriction,
    User,
    UserEquipment,
)
from .phase3 import router as food_router
from .profile import profile_view, require_profile
from .recommend import KEYS, catalog, normalize, nutrition, nutrition_complete, recommend
from .schemas import (
    BudgetInput,
    ChatInput,
    CheckInInput,
    ExpenseCreate,
    ExpenseInput,
    FeedbackInput,
    LogInput,
    ProfileInput,
)

app = FastAPI(title="Cravo API", version="0.1.0", docs_url=None if PRODUCTION else "/docs")
app.add_middleware(
    CORSMiddleware,
    allow_origins=ORIGINS,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "DELETE"],
    allow_headers=["Content-Type"],
)
app.include_router(auth.router)
app.include_router(food_router)
app.include_router(catalogue.router)
app.include_router(intent.router)
app.include_router(food_graph.router)
app.include_router(pantry_import.router)
app.include_router(grocery_vision.router)
app.include_router(meal_plans.router)
app.include_router(taste.router)
app.include_router(location.router)
app.include_router(commerce.router)
app.include_router(swiggy.router)
windows = {}
rate_lock = Lock()


@app.middleware("http")
async def guard(request, call_next):
    if request.method in {"POST", "PUT", "DELETE"}:
        origin = request.headers.get("origin")
        if (origin and origin not in ORIGINS) or request.headers.get("sec-fetch-site") == "cross-site":
            return JSONResponse(
                {"detail": "This request came from an unapproved origin."}, status_code=403
            )
        if request.headers.get("content-length", "").isdigit() and int(
            request.headers["content-length"]
        ) > (
            grocery_vision.MAX_IMAGE
            if request.url.path == "/food/inventory/photo"
            else 80_000
            if request.url.path.startswith("/food/inventory/")
            else 16_384
        ):
            return JSONResponse({"detail": "The request is too large."}, status_code=413)
    path = request.url.path
    if (
        path.startswith(
            (
                "/food/discover",
                "/food/videos/",
                "/food/packs",
                "/food/catalogue/mealdb--",
                "/food/catalogue/wikibooks--",
                "/food/graph/products",
                "/food/graph/barcode/",
                "/food/graph/local-offers",
                "/food/location/markets",
                "/food/commerce/groceries",
            )
        )
        or path == "/food/catalogue"
        and request.query_params.get("scope") == "external"
    ) and request.method == "GET":
        path = "/public-provider-read"
    if (
        path == "/public-provider-read"
        or request.method == "POST"
        and path
        in {
            "/auth/login",
            "/auth/register",
            "/auth/demo",
            "/assistant",
            "/checkins",
            "/food/decide",
            "/food/compare",
            "/food/quotes/preview",
            "/food/location/resolve",
            "/food/inventory/preview",
            "/food/inventory/photo",
            "/food/inventory/confirm",
            "/food/planning/preview",
            "/food/planning/confirm",
        }
    ):
        cutoff = int(monotonic() // 60)
        # shortcut: counters are per process, use a shared limiter before running multiple public workers
        token = request.cookies.get(auth.COOKIE, "")
        client = (
            auth.digest(token[:43])
            if len(token) == 43
            and (
                path
                in {
                    "/assistant",
                    "/checkins",
                    "/food/decide",
                    "/food/compare",
                    "/food/quotes/preview",
                    "/public-provider-read",
                }
                or path.startswith(("/food/inventory/", "/food/planning/"))
            )
            else (request.client.host if request.client else "local")
        )
        with rate_lock:
            if len(windows) >= 2000:
                for key in [key for key in windows if key[0] != cutoff]:
                    windows.pop(key, None)
            key = (cutoff, path, client)
            if key not in windows and len(windows) >= 2000:
                return JSONResponse({"detail": "Please try again in a minute."}, status_code=429)
            windows[key] = windows.get(key, 0) + 1
            if windows[key] > (40 if path in {"/checkins", "/public-provider-read"} else 12):
                return JSONResponse(
                    {"detail": "Please try again in a minute."},
                    status_code=429,
                    headers={"Retry-After": "60"},
                )
    response = await call_next(request)
    response.headers["Cache-Control"] = "no-store"
    response.headers["X-Content-Type-Options"] = "nosniff"
    return response


@app.exception_handler(RequestValidationError)
async def validation_error(_request, exc):
    errors = [{key: entry[key] for key in ("loc", "msg", "type")} for entry in exc.errors()]
    return JSONResponse({"detail": errors}, status_code=422)


@app.get("/health")
def health():
    return {"status": "ok", "offline": True} if OFFLINE else {"status": "ok"}


@app.get("/me")
def me(db: DB, user: Account):
    return {"email": user.email, "demo": user.demo, "profile": profile_view(db, user.id)}


@app.put("/profile")
def save_profile(body: ProfileInput, db: DB, user: Account):
    ledger.lock_account(db, user.id)
    existing = db.get(Profile, user.id)
    if existing and existing.city != body.city and (settings := db.get(FoodSettings, user.id)):
        settings.area, settings.pincode, settings.location = "", "", None
    fields = body.model_dump(exclude={"exclusions", "equipment"})
    # Older clients may omit the new optional setting. Only explicit null clears it.
    if existing and "daily_calorie_target" not in body.model_fields_set:
        fields["daily_calorie_target"] = existing.daily_calorie_target
    profile = db.merge(Profile(user_id=user.id, **fields))
    db.flush()
    db.execute(delete(Restriction).where(Restriction.user_id == user.id))
    db.execute(delete(UserEquipment).where(UserEquipment.user_id == user.id))
    db.add_all(
        Restriction(user_id=user.id, name=name)
        for name in {normalize(value) for value in body.exclusions}
    )
    db.add_all(UserEquipment(user_id=user.id, equipment_id=value) for value in set(body.equipment))
    db.commit()
    return profile_view(db, profile.user_id)


@app.delete("/me", status_code=204)
def erase_account(db: DB, user: Account):
    db.execute(delete(User).where(User.id == user.id))
    db.commit()


@app.get("/budgets")
def budgets(db: DB, user: Account):
    return ledger.budget_overview(db, user.id, today())


@app.post("/budgets")
def set_budget(body: BudgetInput, db: DB, user: Account):
    budget = ledger.save_budget(db, user.id, body)
    db.commit()
    return ledger.summarize(db, budget)


@app.get("/expenses")
def expenses(db: DB, user: Account, budget_id: int | None = None):
    return expense_rows(db, user.id, budget_id)


def expense_rows(db, user_id, budget_id=None):
    query = ledger.expense_query(user_id)
    if budget_id:
        query = query.where(Expense.budget_id == budget_id)
    return [
        ledger.expense_view(expense)
        for expense in db.scalars(query.order_by(Expense.day.desc(), Expense.id.desc()))
    ]


@app.post("/expenses", status_code=201)
def create_expense(body: ExpenseCreate, db: DB, user: Account):
    ledger.lock_account(db, user.id)
    key = str(body.request_key)
    expense = db.scalar(ledger.expense_query(user.id).where(Expense.request_key == key))
    if not expense:
        budget = ledger.require_budget(db, user.id, body.day)
        expense = Expense(
            budget_id=budget.id, request_key=key, **body.model_dump(exclude={"request_key"})
        )
        db.add(expense)
    db.commit()
    return ledger.expense_view(expense)


def owned_expense(db, user_id, expense_id):
    expense = db.scalar(ledger.expense_query(user_id).where(Expense.id == expense_id))
    if not expense:
        raise HTTPException(404, "This expense could not be found.")
    return expense


@app.put("/expenses/{expense_id}")
def edit_expense(expense_id: int, body: ExpenseInput, db: DB, user: Account):
    ledger.lock_account(db, user.id)
    expense = owned_expense(db, user.id, expense_id)
    budget = ledger.require_budget(db, user.id, body.day)
    for field, value in body.model_dump().items():
        setattr(expense, field, value)
    expense.budget_id = budget.id
    db.commit()
    return ledger.expense_view(expense)


@app.delete("/expenses/{expense_id}", status_code=204)
def delete_expense(expense_id: int, db: DB, user: Account):
    ledger.lock_account(db, user.id)
    db.delete(owned_expense(db, user.id, expense_id))
    db.commit()


@app.get("/recipes")
def recipes(
    db: DB,
    user: Account,
    q: str = "",
    diet: Literal["vegan", "vegetarian", "eggetarian", "omnivore", "jain"] | None = None,
    equipment: Literal["kettle", "stove", "microwave", "thermometer", "none"] | None = None,
    picker: bool = False,
):
    if picker and not any((q, diet, equipment)):
        from .media import local_image
        from .recommend import IMAGES

        ingredient_names = {}
        for key, name in db.execute(
            select(RecipeIngredient.recipe_id, Ingredient.name).join(Ingredient)
        ):
            ingredient_names.setdefault(key, []).append(name)
        return [
            {
                "id": key,
                "name": name,
                "image": local_image("food", key, IMAGES),
                "search": " ".join(
                    [
                        name,
                        *ingredient_names.get(key, []),
                        *(tag[6:] for tag in tags if tag.startswith("alias:")),
                    ]
                ),
            }
            for key, name, tags in db.execute(
                select(Recipe.id, Recipe.name, Recipe.tags).order_by(Recipe.name)
            )
        ]
    profile = profile_view(db, user.id)
    meals = catalog(db, profile["city"] if profile else "Bengaluru")
    from .recommend import diet_matches

    needle = q[:80].strip().casefold()
    return [
        meal
        for meal in meals
        if (not diet or (diet_matches(meal, "jain") if diet == "jain" else meal["diet"] == diet))
        and (not profile or profile["diet"] != "jain" or diet_matches(meal, "jain"))
        and (diet != "jain" or not profile or profile["diet"] != "vegan" or diet_matches(meal, "vegan"))
        and (
            not equipment
            or (not meal["equipment"] if equipment == "none" else equipment in meal["equipment"])
        )
        and (
            not needle
            or needle
            in (meal["name"] + " " + " ".join(part["name"] for part in meal["ingredients"])).casefold()
        )
    ]


@app.post("/checkins")
def check_in(body: CheckInInput, db: DB, user: Account):
    profile = require_profile(db, user.id)
    balance = ledger.summarize(db, ledger.period_for(db, user.id, today()))
    result = recommend(db, user.id, profile, body, balance, use_model=not user.demo)
    db.add(
        CheckIn(
            user_id=user.id,
            context=body.model_dump(mode="json"),
            results=[meal["id"] for meal in result["meals"]],
        )
    )
    db.commit()
    return result


@app.get("/assistant/history")
def assistant_history(db: DB, user: Account):
    rows = db.scalars(
        select(AssistantExchange)
        .where(AssistantExchange.user_id == user.id)
        .order_by(AssistantExchange.id.desc())
        .limit(20)
    ).all()
    return [{"question": row.question, **row.response} for row in reversed(rows)]


@app.delete("/assistant/history", status_code=204)
def clear_assistant_history(db: DB, user: Account):
    ledger.lock_account(db, user.id)
    db.execute(delete(AssistantExchange).where(AssistantExchange.user_id == user.id))
    db.commit()


@app.post("/assistant")
def assistant(body: ChatInput, db: DB, user: Account):
    # Product-search navigation does not consult prices, personal calorie/diet
    # settings, previous conversation or remaining budget. Keep the existing
    # profile gate and authenticated history transaction, but avoid those reads.
    result = companion.shopping_action(body.message)
    if result is not None:
        if db.get(Profile, user.id) is None:
            raise HTTPException(409, "Complete your profile first.")
    else:
        profile = require_profile(db, user.id)
        balance = ledger.summarize(db, ledger.period_for(db, user.id, today()))
        latest = db.scalar(
            select(AssistantExchange)
            .where(AssistantExchange.user_id == user.id)
            .order_by(AssistantExchange.id.desc())
            .limit(1)
        )
        result = companion.evaluate(
            db,
            user,
            profile,
            balance,
            body.message,
            latest.response if latest else None,
            active_recipe=body.recipe_id,
        )
    ledger.lock_account(db, user.id)
    db.add(AssistantExchange(user_id=user.id, question=body.message, response=jsonable_encoder(result)))
    db.flush()
    keep = (
        select(AssistantExchange.id)
        .where(AssistantExchange.user_id == user.id)
        .order_by(AssistantExchange.id.desc())
        .limit(20)
    )
    db.execute(
        delete(AssistantExchange).where(
            AssistantExchange.user_id == user.id, AssistantExchange.id.not_in(keep)
        )
    )
    db.commit()
    return result


def log_view(log):
    return dict(
        id=log.id,
        recipe_id=log.recipe_id,
        meal=log.recipe.name,
        servings=log.servings,
        day=log.day,
        nutrition=log.nutrition,
        nutrition_complete=log.nutrition_complete,
    )


@app.get("/history")
def history(db: DB, user: Account):
    return history_rows(db, user.id, today())


def history_rows(db, user_id, day):
    # Only the columns used by Activity/Nutrition. Loading Recipe ORM
    # objects also fetched every historical recipe's ingredients & equipment.
    items = [
        dict(row)
        for row in db.execute(
            select(
                MealLog.id,
                MealLog.recipe_id,
                Recipe.name.label("meal"),
                MealLog.servings,
                MealLog.day,
                MealLog.nutrition,
                MealLog.nutrition_complete,
            )
            .join(Recipe, Recipe.id == MealLog.recipe_id)
            .where(MealLog.user_id == user_id)
            .order_by(MealLog.day.desc(), MealLog.id.desc())
        ).mappings()
    ]
    grouped = {day - timedelta(days=offset): [] for offset in reversed(range(7))}
    for item in items:
        if item["day"] in grouped:
            grouped[item["day"]].append(item)
    daily = [
        {
            "day": current,
            "count": len(logs),
            "incomplete_count": sum(log["nutrition_complete"] is not True for log in logs),
            **{key: round(sum(log["nutrition"].get(key) or 0 for log in logs), 1) for key in KEYS},
        }
        for current, logs in grouped.items()
    ]
    last = db.scalar(
        select(CheckIn.created_at).where(CheckIn.user_id == user_id).order_by(CheckIn.id.desc()).limit(1)
    )
    if last and last.tzinfo is None:
        last = last.replace(tzinfo=UTC)
    return {"logs": items, "daily": daily, "last_checkin": last}


@app.get("/dashboard")
def dashboard(db: DB, user: Account):
    # One authentication and one database connection per dashboard refresh.
    # No shared/user-independent cache; middleware enforces no-store.
    day = today()
    return {
        "budgets": ledger.budget_overview(db, user.id, day),
        "expenses": expense_rows(db, user.id),
        "history": history_rows(db, user.id, day),
    }


@app.post("/logs", status_code=201)
def create_log(body: LogInput, db: DB, user: Account):
    ledger.lock_account(db, user.id)
    key = str(body.request_key)
    previous = db.scalar(select(MealLog).where(MealLog.user_id == user.id, MealLog.request_key == key))
    if previous:
        return log_view(previous)
    recipe = db.get(Recipe, body.recipe_id)
    if not recipe:
        raise HTTPException(404, "This recipe could not be found.")
    day = today()
    budget = ledger.require_budget(db, user.id, day) if body.expense else None
    log = MealLog(
        user_id=user.id,
        recipe_id=recipe.id,
        recipe=recipe,
        servings=body.servings,
        day=day,
        nutrition=nutrition(recipe, body.servings),
        nutrition_complete=nutrition_complete(recipe),
        request_key=key,
    )
    db.add(log)
    db.flush()
    if body.use_pantry:
        inventory.consume_meal(db, user.id, recipe, body.servings, log)
    if budget:
        db.add(
            Expense(
                budget_id=budget.id,
                meal_log_id=log.id,
                label=recipe.name,
                category="Home cooking",
                amount=body.expense,
                day=day,
                request_key=f"meal-{log.id}",
            )
        )
    db.commit()
    return log_view(log)


@app.put("/recipes/{recipe_id}/feedback")
def feedback(recipe_id: str, body: FeedbackInput, db: DB, user: Account):
    if not db.get(Recipe, recipe_id):
        raise HTTPException(404, "This recipe could not be found.")
    ledger.lock_account(db, user.id)
    db.merge(Feedback(user_id=user.id, recipe_id=recipe_id, rating=body.rating))
    db.commit()
    return {"rating": body.rating}


class ApiPrefixMiddleware:
    """Strip the /api mount prefix preserved by Vercel Services rewrites."""

    def __init__(self, asgi_app):
        self.asgi_app = asgi_app

    async def __call__(self, scope, receive, send):
        if scope["type"] in ("http", "websocket"):
            path = scope.get("path", "")
            if path == "/api" or path.startswith("/api/"):
                scope = dict(scope)
                scope["path"] = path[4:] or "/"
                raw_path = scope.get("raw_path")
                if isinstance(raw_path, bytes) and (
                    raw_path == b"/api" or raw_path.startswith(b"/api/")
                ):
                    scope["raw_path"] = raw_path[4:] or b"/"
                root_path = scope.get("root_path") or ""
                if not root_path.endswith("/api"):
                    scope["root_path"] = root_path + "/api"
        await self.asgi_app(scope, receive, send)


app.add_middleware(ApiPrefixMiddleware)
