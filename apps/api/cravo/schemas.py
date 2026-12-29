from datetime import date
from typing import Annotated, Literal
from uuid import UUID

from pydantic import (
    BaseModel,
    ConfigDict,
    EmailStr,
    Field,
    StringConstraints,
    field_validator,
    model_validator,
)

from .config import today

City = Literal["Bengaluru", "Chennai", "Delhi", "Hyderabad", "Mumbai", "Pune"]
Diet = Literal["omnivore", "eggetarian", "vegetarian", "vegan", "jain"]
Tool = Literal["kettle", "stove", "microwave", "thermometer"]
Goal = Literal["balanced", "high-protein", "high-fibre"]
Category = Literal["Groceries", "Canteen", "Eating out", "Home cooking", "Delivery", "Other"]
Money = Annotated[int, Field(strict=True, gt=0, le=10_000_000)]
MealCap = Annotated[int, Field(strict=True, ge=0, le=10_000_000)]
Minutes = Annotated[int, Field(strict=True, ge=1, le=180)]
Word = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=50)]


class Input(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Credentials(Input):
    email: EmailStr
    password: str = Field(min_length=10, max_length=128)


class ProfileInput(Input):
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=60)]
    city: City
    diet: Diet
    goal: Goal
    minutes: Minutes
    exclusions: list[Word] = Field(default_factory=list, max_length=25)
    equipment: list[Tool] = Field(default_factory=list, max_length=4)
    reminder: bool = True
    daily_calorie_target: int | None = Field(default=None, strict=True, ge=1, le=20_000)


class BudgetInput(Input):
    starts: date
    ends: date
    allocated: Money
    daily_limit: Money | None = None

    @model_validator(mode="after")
    def period(self):
        if not 0 <= (self.ends - self.starts).days <= 365:
            raise ValueError("Choose a budget period between 1 and 366 days.")
        return self


class ExpenseInput(Input):
    label: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]
    category: Category
    amount: Money
    day: date

    @field_validator("day")
    @classmethod
    def no_future(cls, day):
        if day > today():
            raise ValueError("Expenses must be dated today or earlier.")
        return day


class ExpenseCreate(ExpenseInput):
    request_key: UUID


class CheckInInput(Input):
    minutes: Minutes | None = None
    cap: MealCap | None = None
    mood: Literal["steady", "tired", "stressed", "energized"] = "steady"
    hunger: Literal["light", "hungry", "very hungry"] = "hungry"
    equipment: list[Tool] | None = Field(default=None, max_length=4)
    diet: Diet | None = None
    goal: Goal | None = None
    pantry: list[Word] = Field(default_factory=list, max_length=25)
    avoid: list[Word] = Field(default_factory=list, max_length=25)


class ChatInput(Input):
    recipe_id: Annotated[str, StringConstraints(pattern=r"^[a-z0-9-]{1,75}$")] | None = None
    message: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=500)]


class LogInput(Input):
    use_pantry: bool = False
    recipe_id: Annotated[str, StringConstraints(min_length=1, max_length=75)]
    servings: int = Field(strict=True, ge=1, le=10)
    expense: Money | None = None
    request_key: UUID


class FeedbackInput(Input):
    rating: int = Field(strict=True, ge=1, le=5)
