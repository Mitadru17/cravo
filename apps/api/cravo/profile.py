from fastapi import HTTPException
from sqlalchemy import select

from .models import Profile, Restriction, UserEquipment


def profile_view(db, user_id):
    profile = db.get(Profile, user_id)
    if not profile:
        return None
    return dict(
        name=profile.name,
        city=profile.city,
        diet=profile.diet,
        goal=profile.goal,
        minutes=profile.minutes,
        reminder=profile.reminder,
        daily_calorie_target=profile.daily_calorie_target,
        equipment=list(
            db.scalars(select(UserEquipment.equipment_id).where(UserEquipment.user_id == user_id))
        ),
        exclusions=list(db.scalars(select(Restriction.name).where(Restriction.user_id == user_id))),
    )


def require_profile(db, user_id):
    profile = profile_view(db, user_id)
    if not profile:
        raise HTTPException(409, "Complete your profile first.")
    return profile
