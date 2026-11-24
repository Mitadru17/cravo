from calendar import monthrange
from datetime import date

from fastapi import HTTPException
from sqlalchemy import case, func, select, update

from .config import today
from .models import Budget, Expense, User
from .schemas import BudgetInput


def month(day):
    return day.replace(day=1), day.replace(day=monthrange(day.year, day.month)[1])


def lock_account(db, user_id):
    # Serialize account writes in PostgreSQL and acquire the SQLite writer lock.
    db.execute(
        update(User)
        .where(User.id == user_id)
        .values(id=User.id)
        .execution_options(synchronize_session=False)
    )


def period_for(db, user_id, day):
    return db.scalar(
        select(Budget).where(Budget.user_id == user_id, Budget.starts <= day, Budget.ends >= day)
    )


def save_budget(db, user_id, body: BudgetInput):
    lock_account(db, user_id)
    matches = db.scalars(
        select(Budget).where(
            Budget.user_id == user_id, Budget.starts <= body.ends, Budget.ends >= body.starts
        )
    ).all()
    if matches:
        existing = matches[0]
        if len(matches) > 1 or (existing.starts, existing.ends) != (body.starts, body.ends):
            raise HTTPException(
                409, "These dates overlap an existing food budget. Choose another period."
            )
        existing.allocated, existing.daily_limit = body.allocated, body.daily_limit
        return existing
    budget = Budget(user_id=user_id, **body.model_dump())
    db.add(budget)
    db.flush()
    return budget


def summarize(db, budget, day=None):
    if not budget:
        return None
    day = day or today()
    spent, spent_today = db.execute(
        select(
            func.coalesce(func.sum(Expense.amount), 0),
            func.coalesce(func.sum(case((Expense.day == day, Expense.amount), else_=0)), 0),
        ).where(Expense.budget_id == budget.id)
    ).one()
    remaining = budget.allocated - spent
    days = (budget.ends - day).days + 1 if budget.starts <= day <= budget.ends else 0
    allowance = max(remaining, 0) // days if days else 0
    daily_left = max(0, (remaining + spent_today) // days - spent_today) if days else 0
    if budget.daily_limit is not None:
        daily_left = min(daily_left, max(0, budget.daily_limit - spent_today))
    return dict(
        id=budget.id,
        starts=budget.starts,
        ends=budget.ends,
        allocated=budget.allocated,
        daily_limit=budget.daily_limit,
        spent=spent,
        spent_today=spent_today,
        remaining=remaining,
        days=days,
        allowance=allowance,
        daily_left=daily_left,
    )


def expense_view(expense):
    return {
        name: getattr(expense, name)
        for name in ("id", "budget_id", "amount", "day", "label", "category", "meal_log_id")
    }


def expense_query(user_id):
    return select(Expense).join(Budget).where(Budget.user_id == user_id)


def require_budget(db, user_id, day: date):
    budget = period_for(db, user_id, day)
    if not budget:
        raise HTTPException(409, "Set a food budget covering this date before recording spending.")
    return budget
