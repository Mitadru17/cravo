from datetime import date, datetime, timedelta
from typing import Annotated, Literal
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from pydantic import AnyHttpUrl, Field, StringConstraints, field_validator, model_validator

from .models import now
from .schemas import CheckInInput, Diet, Input, MealCap, Minutes, Money

Text = Annotated[str, StringConstraints(strip_whitespace=True, max_length=80)]
RequiredText = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)]
Slug = Annotated[str, StringConstraints(pattern=r"^[a-z0-9-]{1,75}$")]
Clock = Annotated[str, StringConstraints(pattern=r"^(?:[01][0-9]|2[0-3]):[0-5][0-9]$")]
Pin = Annotated[str, StringConstraints(pattern=r"^(?:[1-9][0-9]{5})?$")]
Servings = Annotated[int, Field(strict=True, ge=1, le=10)]
Grams = Annotated[int, Field(strict=True, ge=1, le=50_000)]
Preference = Literal["balanced", "low-cost", "convenience"]
Channel = Literal["delivery", "nearby", "groceries", "local"]
Slot = Literal["breakfast", "lunch", "dinner"]


class ContextInput(Input):
    area: Text = ""
    pincode: Pin = ""
    preference: Preference = "balanced"
    timezone: Annotated[str, StringConstraints(max_length=60)] = "Asia/Kolkata"
    quiet_start: Clock = "22:00"
    quiet_end: Clock = "07:00"
    notifications: bool = True

    @field_validator("timezone")
    @classmethod
    def timezone_exists(cls, value):
        try:
            ZoneInfo(value)
        except (ZoneInfoNotFoundError, ValueError):
            raise ValueError("Choose a valid time zone.") from None
        return value


class PantryInput(Input):
    grams: Grams
    expires_on: date | None = None


class QuoteEvidence(Input):
    kind: Literal["checkout", "menu", "purchase"]
    total: Money | None = None
    discount: MealCap | None = None
    packaging: MealCap | None = None
    delivery: MealCap | None = None
    taxes: MealCap | None = None
    platform: MealCap | None = None
    restaurant: Text = ""


class CheckoutText(Input):
    text: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=9000)]


class ShopQuoteInput(Input):
    channel: Channel
    vendor: RequiredText
    title: RequiredText
    ingredient_id: Slug | None = None
    recipe_id: Slug | None = None
    price: Money
    quantity: Grams
    fees: MealCap | None = None
    minimum: MealCap = 0
    minutes: Minutes | None = None
    available: bool = True
    diet: Diet | None = None
    observed_at: datetime
    url: AnyHttpUrl | None = None
    evidence: QuoteEvidence | None = None

    @model_validator(mode="after")
    def validate_quote(self):
        prepared = self.channel in {"delivery", "nearby"}
        if self.evidence and (
            not prepared
            or (
                self.evidence.kind == "checkout"
                and (self.channel != "delivery" or self.evidence.total is None)
            )
        ):
            raise ValueError("A prepared checkout needs its confirmed total and delivery channel.")
        if prepared and (not self.recipe_id or self.ingredient_id or self.quantity > 10):
            raise ValueError("A prepared quote needs a recipe and 1–10 advertised servings.")
        if not prepared and (self.recipe_id or not self.ingredient_id or self.diet):
            raise ValueError(
                "An ingredient quote needs a catalog ingredient and a pack weight in grams."
            )
        if self.observed_at.utcoffset() is None or self.observed_at > now() + timedelta(minutes=2):
            raise ValueError("Use an observation time with a timezone, no later than now.")
        if self.url and (
            self.url.scheme != "https"
            or self.url.username
            or self.url.password
            or len(str(self.url)) > 500
        ):
            raise ValueError("Use a public HTTPS product link without credentials.")
        return self


class CompareInput(Input):
    context: CheckInInput | None = None
    recipe_id: Slug
    servings: Servings = 1
    cap: MealCap | None = None
    minutes: Minutes | None = None
    preference: Preference | None = None
    local_minutes: Annotated[int, Field(strict=True, ge=0, le=180)] | None = None
    refresh_prices: bool = False


class ReminderInput(Input):
    label: RequiredText
    time: Clock
    category: Literal["meal", "budget", "hydration", "planning", "weekly-budget"] = "meal"
    enabled: bool = True


class PlanInput(Input):
    recipe_id: Slug
    servings: Servings = 1
