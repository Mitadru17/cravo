from datetime import datetime, time, timedelta
from zoneinfo import ZoneInfo

from sqlalchemy import func, select

from .acquisition import aware
from .models import Budget, Expense, Notice, PantryBatch, PantryItem, Reminder

REMINDER_ROUTES = {
    "meal": "/plan",
    "budget": "/budget",
    "hydration": "/today",
    "planning": "/plan",
    "weekly-budget": "/budget",
}


def quiet(clock, start, end):
    if start == end:
        return False
    return start <= clock < end if start < end else clock >= start or clock < end


def delivery_allowed(preferences, instant):
    local = instant.astimezone(ZoneInfo(preferences["timezone"]))
    return preferences["notifications"] and not quiet(
        local.strftime("%H:%M"), preferences["quiet_start"], preferences["quiet_end"]
    )


def due_notices(db, user_id, preferences, instant, balance):
    local = instant.astimezone(ZoneInfo(preferences["timezone"]))
    if not delivery_allowed(preferences, instant):
        return []
    day = local.date()
    existing = set(
        db.scalars(
            select(Notice.key).where(
                Notice.user_id == user_id, Notice.occurred_at >= instant - timedelta(days=2)
            )
        )
    )
    events = []
    reminders = db.scalars(
        select(Reminder).where(Reminder.user_id == user_id, Reminder.enabled.is_(True))
    )
    for reminder in reminders:
        due = datetime.combine(day, time.fromisoformat(reminder.time), tzinfo=local.tzinfo)
        if due > local:
            due -= timedelta(days=1)
        if local - due > timedelta(hours=12) or aware(reminder.created) > due + timedelta(minutes=1):
            continue
        if reminder.category == "weekly-budget" and due.weekday() != 6:
            continue
        snoozed = aware(reminder.snooze_until) if reminder.snooze_until else None
        if snoozed and snoozed > instant:
            continue
        followup = snoozed and snoozed >= due
        suffix = "-snoozed" if followup else ""
        key = f"meal-{reminder.id}-{due.date().isoformat()}{suffix}"
        if reminder.category == "weekly-budget":
            week = due.date()
            amount = db.scalar(
                select(func.coalesce(func.sum(Expense.amount), 0))
                .join(Budget)
                .where(
                    Budget.user_id == user_id,
                    Expense.day.between(week - timedelta(days=6), week),
                )
            )
            title = f"Weekly food spending · ₹{amount // 100:,}.{amount % 100:02d}"
        else:
            title = reminder.label
        events.append((key, title, REMINDER_ROUTES[reminder.category]))
    if balance and 0 <= balance["daily_left"] < 2500:
        events.append((f"budget-{day}", "Your food allowance is below ₹25 today.", "/check-in"))
    expiry_count = len(
        db.scalars(
            select(PantryItem.ingredient_id).where(
                PantryItem.user_id == user_id,
                PantryItem.expires_on >= day,
                PantryItem.expires_on <= day + timedelta(days=2),
            )
        ).all()
    )
    expiry_count += len(
        db.scalars(
            select(PantryBatch.id).where(
                PantryBatch.user_id == user_id,
                PantryBatch.quantity > 0,
                PantryBatch.expires_on >= day,
                PantryBatch.expires_on <= day + timedelta(days=2),
            )
        ).all()
    )
    if expiry_count:
        label = "ingredient expires" if expiry_count == 1 else "ingredients expire"
        events.append((f"pantry-{day}", f"{expiry_count} pantry {label} within 2 days.", "/pantry"))
    return [
        Notice(user_id=user_id, key=key, title=title, path=path, occurred_at=instant)
        for key, title, path in events
        if key not in existing
    ]
