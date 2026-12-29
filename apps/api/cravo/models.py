from datetime import UTC, date, datetime

from sqlalchemy import JSON, CheckConstraint, DateTime, ForeignKey, String, UniqueConstraint, false
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship


class Base(DeclarativeBase):
    pass


def now():
    return datetime.now(UTC)


class User(Base):
    __tablename__ = "users"
    id: Mapped[int] = mapped_column(primary_key=True)
    email: Mapped[str] = mapped_column(String(254), unique=True)
    password_hash: Mapped[str] = mapped_column(String(255))
    demo: Mapped[bool] = mapped_column(default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class SessionToken(Base):
    __tablename__ = "sessions"
    digest: Mapped[str] = mapped_column(String(64), primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    expires: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)


class Profile(Base):
    __tablename__ = "profiles"
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    name: Mapped[str] = mapped_column(String(60))
    city: Mapped[str] = mapped_column(String(40))
    diet: Mapped[str] = mapped_column(String(20))
    goal: Mapped[str] = mapped_column(String(20))
    minutes: Mapped[int]
    reminder: Mapped[bool] = mapped_column(default=True)
    daily_calorie_target: Mapped[int | None]


class Restriction(Base):
    __tablename__ = "restrictions"
    user_id: Mapped[int] = mapped_column(
        ForeignKey("profiles.user_id", ondelete="CASCADE"), primary_key=True
    )
    name: Mapped[str] = mapped_column(String(50), primary_key=True)


class Equipment(Base):
    __tablename__ = "equipment"
    id: Mapped[str] = mapped_column(String(20), primary_key=True)


class UserEquipment(Base):
    __tablename__ = "user_equipment"
    user_id: Mapped[int] = mapped_column(
        ForeignKey("profiles.user_id", ondelete="CASCADE"), primary_key=True
    )
    equipment_id: Mapped[str] = mapped_column(ForeignKey("equipment.id"), primary_key=True)


class Ingredient(Base):
    __tablename__ = "ingredients"
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    name: Mapped[str] = mapped_column(String(90))
    fdc_id: Mapped[int]
    fdc_description: Mapped[str] = mapped_column(String(200))
    nutrients: Mapped[dict] = mapped_column(JSON)
    allergens: Mapped[list] = mapped_column(JSON)
    allergens_known: Mapped[bool] = mapped_column(default=True)


class Price(Base):
    __tablename__ = "ingredient_prices"
    __table_args__ = (CheckConstraint("paise_per_kg > 0"),)
    ingredient_id: Mapped[str] = mapped_column(ForeignKey("ingredients.id"), primary_key=True)
    city: Mapped[str] = mapped_column(String(40), primary_key=True)
    observed_on: Mapped[date] = mapped_column(primary_key=True)
    paise_per_kg: Mapped[int]
    source: Mapped[str] = mapped_column(String(200))


class Recipe(Base):
    __tablename__ = "recipes"
    __table_args__ = (CheckConstraint("minutes > 0 AND servings > 0"),)
    id: Mapped[str] = mapped_column(String(75), primary_key=True)
    name: Mapped[str] = mapped_column(String(90))
    description: Mapped[str] = mapped_column(String(400))
    diet: Mapped[str] = mapped_column(String(20))
    minutes: Mapped[int]
    servings: Mapped[int]
    instructions: Mapped[list] = mapped_column(JSON)
    tags: Mapped[list] = mapped_column(JSON)
    ingredients: Mapped[list["RecipeIngredient"]] = relationship(lazy="selectin")
    equipment: Mapped[list[Equipment]] = relationship(secondary="recipe_equipment", lazy="selectin")


class RecipeIngredient(Base):
    __tablename__ = "recipe_ingredients"
    __table_args__ = (CheckConstraint("grams > 0"),)
    recipe_id: Mapped[str] = mapped_column(
        ForeignKey("recipes.id", ondelete="CASCADE"), primary_key=True
    )
    ingredient_id: Mapped[str] = mapped_column(ForeignKey("ingredients.id"), primary_key=True)
    grams: Mapped[int]
    ingredient: Mapped[Ingredient] = relationship(lazy="joined")


class RecipeEquipment(Base):
    __tablename__ = "recipe_equipment"
    recipe_id: Mapped[str] = mapped_column(
        ForeignKey("recipes.id", ondelete="CASCADE"), primary_key=True
    )
    equipment_id: Mapped[str] = mapped_column(ForeignKey("equipment.id"), primary_key=True)


class Budget(Base):
    __tablename__ = "budgets"
    __table_args__ = (
        UniqueConstraint("user_id", "starts", "ends"),
        CheckConstraint("allocated > 0 AND ends >= starts"),
        CheckConstraint("daily_limit IS NULL OR daily_limit > 0"),
    )
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    starts: Mapped[date]
    ends: Mapped[date]
    allocated: Mapped[int]
    daily_limit: Mapped[int | None]


class MealLog(Base):
    __tablename__ = "meal_logs"
    __table_args__ = (UniqueConstraint("user_id", "request_key"), CheckConstraint("servings > 0"))
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    recipe_id: Mapped[str] = mapped_column(ForeignKey("recipes.id"))
    servings: Mapped[int]
    day: Mapped[date]
    nutrition: Mapped[dict] = mapped_column(JSON)
    # Null marks logs recorded before ingredient completeness was saved.
    nutrition_complete: Mapped[bool | None]
    request_key: Mapped[str] = mapped_column(String(36))
    recipe: Mapped[Recipe] = relationship(lazy="joined")


class Expense(Base):
    __tablename__ = "expenses"
    __table_args__ = (UniqueConstraint("budget_id", "request_key"), CheckConstraint("amount > 0"))
    id: Mapped[int] = mapped_column(primary_key=True)
    budget_id: Mapped[int] = mapped_column(ForeignKey("budgets.id", ondelete="CASCADE"), index=True)
    meal_log_id: Mapped[int | None] = mapped_column(ForeignKey("meal_logs.id", ondelete="SET NULL"))
    label: Mapped[str] = mapped_column(String(100))
    category: Mapped[str] = mapped_column(String(20))
    amount: Mapped[int]
    day: Mapped[date]
    request_key: Mapped[str] = mapped_column(String(36))


class CheckIn(Base):
    __tablename__ = "checkins"
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    context: Mapped[dict] = mapped_column(JSON)
    results: Mapped[list] = mapped_column(JSON)


class Feedback(Base):
    __tablename__ = "feedback"
    __table_args__ = (CheckConstraint("rating BETWEEN 1 AND 5"),)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    recipe_id: Mapped[str] = mapped_column(ForeignKey("recipes.id"), primary_key=True)
    rating: Mapped[int]
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now, onupdate=now)


class FoodSettings(Base):
    __tablename__ = "food_settings"
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    area: Mapped[str] = mapped_column(String(80))
    pincode: Mapped[str] = mapped_column(String(6))
    preference: Mapped[str] = mapped_column(String(20))
    timezone: Mapped[str] = mapped_column(String(60))
    quiet_start: Mapped[str] = mapped_column(String(5))
    quiet_end: Mapped[str] = mapped_column(String(5))
    notifications: Mapped[bool]
    location: Mapped[dict | None] = mapped_column(JSON)


class PantryItem(Base):
    __tablename__ = "pantry_items"
    __table_args__ = (CheckConstraint("grams > 0"),)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    ingredient_id: Mapped[str] = mapped_column(ForeignKey("ingredients.id"), primary_key=True)
    grams: Mapped[int]
    expires_on: Mapped[date | None]


class ShopQuote(Base):
    __tablename__ = "shop_quotes"
    __table_args__ = (CheckConstraint("price > 0"), CheckConstraint("quantity > 0"))
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    channel: Mapped[str] = mapped_column(String(16))
    vendor: Mapped[str] = mapped_column(String(70))
    title: Mapped[str] = mapped_column(String(100))
    ingredient_id: Mapped[str | None] = mapped_column(ForeignKey("ingredients.id"))
    recipe_id: Mapped[str | None] = mapped_column(ForeignKey("recipes.id"))
    price: Mapped[int]
    quantity: Mapped[int]
    fees: Mapped[int | None]
    minimum: Mapped[int]
    minutes: Mapped[int | None]
    available: Mapped[bool]
    diet: Mapped[str | None] = mapped_column(String(20))
    city: Mapped[str] = mapped_column(String(40))
    area: Mapped[str] = mapped_column(String(80))
    pincode: Mapped[str] = mapped_column(String(6))
    observed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    url: Mapped[str | None] = mapped_column(String(500))
    evidence: Mapped[dict | None] = mapped_column(JSON)


class SavedRecipe(Base):
    __tablename__ = "saved_recipes"
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    key: Mapped[str] = mapped_column(String(90), primary_key=True)
    name: Mapped[str] = mapped_column(String(160))


class PlannedMeal(Base):
    __tablename__ = "planned_meals"
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    day: Mapped[date] = mapped_column(primary_key=True)
    slot: Mapped[str] = mapped_column(String(12), primary_key=True)
    recipe_id: Mapped[str] = mapped_column(ForeignKey("recipes.id"))
    servings: Mapped[int]
    locked: Mapped[bool] = mapped_column(default=False, server_default=false())


class Reminder(Base):
    __tablename__ = "reminders"
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    label: Mapped[str] = mapped_column(String(80))
    category: Mapped[str] = mapped_column(String(20))
    time: Mapped[str] = mapped_column(String(5))
    enabled: Mapped[bool]
    snooze_until: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class Notice(Base):
    __tablename__ = "notices"
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    key: Mapped[str] = mapped_column(String(80), primary_key=True)
    title: Mapped[str] = mapped_column(String(100))
    path: Mapped[str] = mapped_column(String(30))
    occurred_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    read: Mapped[bool] = mapped_column(default=False)


class AssistantExchange(Base):
    __tablename__ = "assistant_exchanges"
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    question: Mapped[str] = mapped_column(String(500))
    response: Mapped[dict] = mapped_column(JSON)


class RecipeSource(Base):
    __tablename__ = "recipe_sources"
    key: Mapped[str] = mapped_column(String(75), primary_key=True)
    title: Mapped[str] = mapped_column(String(160), index=True)
    fetched_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)
    payload: Mapped[dict] = mapped_column(JSON)


class PersonalRecipe(Base):
    __tablename__ = "personal_recipes"
    key: Mapped[str] = mapped_column(String(75), primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    title: Mapped[str] = mapped_column(String(160))
    payload: Mapped[dict] = mapped_column(JSON)


class IngredientVariant(Base):
    __tablename__ = "ingredient_variants"
    id: Mapped[str] = mapped_column(String(36), ForeignKey("ingredients.id"), primary_key=True)
    base_id: Mapped[str] = mapped_column(ForeignKey("ingredients.id"), index=True)
    label: Mapped[str] = mapped_column(String(90))


class GroceryProduct(Base):
    __tablename__ = "grocery_products"
    id: Mapped[str] = mapped_column(String(32), primary_key=True)
    name: Mapped[str] = mapped_column(String(150), index=True)
    brand: Mapped[str] = mapped_column(String(100))
    category: Mapped[str] = mapped_column(String(60))
    ingredient_id: Mapped[str | None] = mapped_column(ForeignKey("ingredients.id"), index=True)


class GroceryVariant(Base):
    __tablename__ = "grocery_variants"
    barcode: Mapped[str] = mapped_column(String(14), primary_key=True)
    product_id: Mapped[str] = mapped_column(ForeignKey("grocery_products.id"), index=True)
    pack: Mapped[str] = mapped_column(String(70))
    quantity: Mapped[int | None]
    unit: Mapped[str | None] = mapped_column(String(8))
    details: Mapped[dict] = mapped_column(JSON)
    observed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    product: Mapped[GroceryProduct] = relationship(lazy="joined")


class RetailObservation(Base):
    __tablename__ = "retail_observations"
    provider: Mapped[str] = mapped_column(String(30), primary_key=True)
    listing: Mapped[str] = mapped_column(String(80), primary_key=True)
    pincode: Mapped[str] = mapped_column(String(6), primary_key=True)
    observed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), primary_key=True, index=True)
    barcode: Mapped[str | None] = mapped_column(ForeignKey("grocery_variants.barcode"))
    attributes: Mapped[dict] = mapped_column(JSON)


class PantryImport(Base):
    __tablename__ = "pantry_imports"
    __table_args__ = (UniqueConstraint("user_id", "request_key"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    request_key: Mapped[str] = mapped_column(String(36))
    expense_id: Mapped[int | None] = mapped_column(ForeignKey("expenses.id", ondelete="SET NULL"))
    method: Mapped[str] = mapped_column(String(16))
    retailer: Mapped[str] = mapped_column(String(80))
    purchased_on: Mapped[date | None]
    food_total: Mapped[int]
    stock_count: Mapped[int]
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class PantryImportKey(Base):
    __tablename__ = "pantry_import_keys"
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    fingerprint: Mapped[str] = mapped_column(String(64), primary_key=True)
    import_id: Mapped[int] = mapped_column(
        ForeignKey("pantry_imports.id", ondelete="CASCADE"), index=True
    )


class PantryBatch(Base):
    __tablename__ = "pantry_batches"
    __table_args__ = (CheckConstraint("quantity >= 0"), CheckConstraint("unit in ('g','ml','each')"))
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    ingredient_id: Mapped[str | None] = mapped_column(ForeignKey("ingredients.id"), index=True)
    barcode: Mapped[str | None] = mapped_column(ForeignKey("grocery_variants.barcode"))
    import_id: Mapped[int | None] = mapped_column(ForeignKey("pantry_imports.id", ondelete="SET NULL"))
    name: Mapped[str] = mapped_column(String(150))
    quantity: Mapped[int]
    unit: Mapped[str] = mapped_column(String(8))
    expires_on: Mapped[date | None]
    purchased_on: Mapped[date | None]
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class PantryMovement(Base):
    __tablename__ = "pantry_movements"
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    ingredient_id: Mapped[str | None] = mapped_column(ForeignKey("ingredients.id"))
    batch_id: Mapped[int | None] = mapped_column(ForeignKey("pantry_batches.id", ondelete="SET NULL"))
    meal_log_id: Mapped[int | None] = mapped_column(
        ForeignKey("meal_logs.id", ondelete="CASCADE"), index=True
    )
    name: Mapped[str] = mapped_column(String(150))
    delta: Mapped[int]
    unit: Mapped[str] = mapped_column(String(8))
    expires_on: Mapped[date | None]
    action: Mapped[str] = mapped_column(String(10))
    reversed: Mapped[bool] = mapped_column(default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class PersonalTaste(Base):
    __tablename__ = "personal_taste"
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    details: Mapped[dict] = mapped_column(JSON)
