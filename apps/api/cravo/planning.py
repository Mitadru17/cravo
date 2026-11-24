from datetime import datetime, time, timedelta
from zoneinfo import ZoneInfo

from sqlalchemy import select

from .acquisition import aware
from .models import Notice, Reminder

REMINDER_ROUTES = {"meal": "/plan", "budget": "/budget", "hydration": "/today", "planning": "/plan"}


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
        snoozed = aware(reminder.snooze_until) if reminder.snooze_until else None
        if snoozed and snoozed > instant:
            continue
        followup = snoozed and snoozed >= due
        suffix = "-snoozed" if followup else ""
        key = f"meal-{reminder.id}-{due.date().isoformat()}{suffix}"
        events.append((key, reminder.label, REMINDER_ROUTES[reminder.category]))
    if balance and 0 <= balance["daily_left"] < 2500:
        events.append((f"budget-{day}", "Your food allowance is below ₹25 today.", "/check-in"))
    return [
        Notice(user_id=user_id, key=key, title=title, path=path, occurred_at=instant)
        for key, title, path in events
        if key not in existing
    ]
