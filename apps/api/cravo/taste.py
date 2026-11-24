from typing import Annotated, Literal

from fastapi import APIRouter, HTTPException
from pydantic import Field, StringConstraints
from sqlalchemy import select

from . import ledger
from .auth import DB, Account
from .models import Ingredient, PersonalTaste
from .schemas import Input

router = APIRouter(prefix="/food/preferences")
Key = Annotated[str, StringConstraints(pattern=r"^[a-z0-9-]{1,36}$")]
Cuisine = Annotated[str, StringConstraints(strip_whitespace=True, min_length=2, max_length=35)]


class TasteInput(Input):
    favorites: list[Key] = Field(default_factory=list, max_length=16)
    dislikes: list[Key] = Field(default_factory=list, max_length=16)
    cuisines: list[Cuisine] = Field(default_factory=list, max_length=12)
    spice: Literal["mild", "medium", "hot"] = "medium"
    experience: Literal["learning", "regular", "confident"] = "learning"
    meal_slot: Literal["breakfast", "lunch", "dinner"] = "dinner"
    shopping: Literal["any", "local", "online"] = "any"


def preferences(db, user_id):
    row = db.get(PersonalTaste, user_id)
    return row.details if row else TasteInput().model_dump()


def preference_view(db, user_id):
    values = preferences(db, user_id)
    keys = set(values["favorites"] + values["dislikes"])
    names = dict(db.execute(select(Ingredient.id, Ingredient.name).where(Ingredient.id.in_(keys))).all())
    return {**values, "names": names}


@router.get("")
def get_preferences(db: DB, user: Account):
    return preference_view(db, user.id)


@router.put("")
def set_preferences(body: TasteInput, db: DB, user: Account):
    values = body.model_dump()
    for field in ("favorites", "dislikes", "cuisines"):
        values[field] = list(dict.fromkeys(values[field]))
    if set(values["favorites"]) & set(values["dislikes"]):
        raise HTTPException(422, "An ingredient can appear in only one preference list.")
    keys = set(values["favorites"] + values["dislikes"])
    rows = set(db.scalars(select(Ingredient.id).where(Ingredient.id.in_(keys))))
    if keys != rows:
        raise HTTPException(422, "Choose ingredients from the food catalogue.")
    ledger.lock_account(db, user.id)
    db.merge(PersonalTaste(user_id=user.id, details=values))
    db.commit()
    return preference_view(db, user.id)


def affinity(values, meal):
    ingredients = {part["id"] for part in meal["ingredients"]}
    likes = len(ingredients & set(values["favorites"]))
    dislikes = len(ingredients & set(values["dislikes"]))
    cuisine = meal.get("cuisine") or ""
    preferred = any(value.casefold() in cuisine.casefold() for value in values["cuisines"])
    spicy = ("spicy" in meal["tags"] and values["spice"] == "hot") - (
        "spicy" in meal["tags"] and values["spice"] == "mild"
    )
    return likes * 2 - dislikes * 3 + preferred + spicy
