"use client";

import { ArrowDownLeft, CalendarDays, ChartNoAxesCombined, CircleAlert, Pencil, Plus, Trash2, Wallet } from "lucide-react";
import { useState } from "react";
import { Blank } from "./common";
import { cash, categories, dateLabel, type Budget, type Budgets, type Expense, type History, type Nutrients } from "./data";

export function BudgetMeter({ budget }: { budget: Budget }) {
  const percent = Math.round(budget.spent / budget.allocated * 100);
  return <div className="budget-meter">
    <div className="meter-track" role="progressbar" aria-label="Food budget used" aria-valuenow={Math.min(100, percent)}
      aria-valuetext={percent + "% used"}><span style={{ width: Math.min(100, percent) + "%" }} /></div>
    <div className="meter-label"><span>{cash(budget.spent)} spent</span><span>{percent}% used</span></div>
  </div>;
}

export function ExpenseRows({ expenses, onEdit, onDelete }: {
  expenses: Expense[]; onEdit?: (expense: Expense) => void; onDelete?: (expense: Expense) => void;
}) {
  if (!expenses.length) return <Blank title="No expenses recorded">Confirmed food expenses will appear here.</Blank>;
  return <ul className="ledger-rows">{expenses.map(expense => <li key={expense.id}>
    <span className="expense-icon"><ArrowDownLeft size={17} /></span>
    <span className="expense-copy"><strong>{expense.label}</strong><small>{expense.category} · {dateLabel(expense.day)}</small></span>
    <strong className="amount">{cash(expense.amount)}</strong>
    {(onEdit || onDelete) && <div className="row-actions">
      {onEdit && <button className="icon-button" aria-label={"Edit " + expense.label} onClick={() => onEdit(expense)}><Pencil size={16} /></button>}
      {onDelete && <button className="icon-button" aria-label={"Delete " + expense.label} onClick={() => onDelete(expense)}><Trash2 size={16} /></button>}
    </div>}
  </li>)}</ul>;
}

export function BudgetPage({ budgets, expenses, onBudget, onExpense, onEdit, onDelete }: {
  budgets: Budgets; expenses: Expense[]; onBudget: () => void; onExpense: () => void;
  onEdit: (expense: Expense) => void; onDelete: (expense: Expense) => void;
}) {
  const [selection, setSelection] = useState<number | null>(null);
  const budget = budgets.periods.find(period => period.id === selection) ?? budgets.active ?? budgets.periods[0];
  const rows = expenses.filter(expense => expense.budget_id === budget?.id);
  const distributed = categories.map(category => ({
    category, amount: rows.filter(row => row.category === category).reduce((sum, row) => sum + row.amount, 0),
  })).filter(item => item.amount);
  const spending = Object.entries(rows.reduce<Record<string, number>>((sum, row) => {
    sum[row.day] = (sum[row.day] ?? 0) + row.amount; return sum;
  }, {})).sort(([a], [b]) => a.localeCompare(b));
  const todayMs = Date.parse(budgets.today + "T12:00:00Z");
  const week = new Date(todayMs - 6*86_400_000).toISOString().slice(0,10);
  const weekly = expenses.filter(row=>row.day >= week && row.day <= budgets.today).reduce((sum,row)=>sum+row.amount,0);
  const elapsed = budget ? Math.max(1, Math.floor((todayMs-Date.parse(budget.starts+"T12:00:00Z"))/86_400_000)+1) : 1;
  const spendRate = budget?.days && budget.spent > 0 ? Math.round(budget.spent/elapsed) : 0;
  const projected = spendRate && budget ? Math.ceil(Math.max(0,budget.remaining)/spendRate) : null;
  const maximum = Math.max(1, ...spending.map(([, amount]) => amount));
  return <>
    <div className="page-actions">
      <label className="period-filter"><CalendarDays size={17} /><span className="sr-only">Budget period</span>
        <select value={budget?.id ?? ""} onChange={event => setSelection(Number(event.target.value))}>
          {!budget && <option value="">No periods yet</option>}{budgets.periods.map(period =>
            <option key={period.id} value={period.id}>{dateLabel(period.starts)} – {dateLabel(period.ends, {day:"numeric",month:"short",year:"numeric"})}</option>)}
        </select></label>
      <div className="form-actions"><button className="button secondary" onClick={onBudget}><Wallet size={17} />{budgets.active ? "Manage budget" : "Set budget"}</button>
        <button className="button primary" onClick={onExpense}><Plus size={18} /> Add expense</button></div>
    </div>
    {budget ? <>
      <div className="finance-overview">
        <section className="finance-total"><p>Remaining food budget</p><strong>{cash(budget.remaining)}</strong>
          <span>{cash(budget.allocated)} allocated for this period</span><BudgetMeter budget={budget} /></section>
        <section className="surface finance-side"><h2>Daily spending room</h2>
          <dl><div><dt>Available today</dt><dd>{cash(budget.daily_left)}</dd></div>
            <div><dt>Flexible daily average</dt><dd>{cash(budget.allowance)}</dd></div>
            <div><dt>Days remaining</dt><dd>{budget.days}</dd></div>
            {budget.daily_limit && <div><dt>Personal daily cap</dt><dd>{cash(budget.daily_limit)}</dd></div>}</dl>
          {budget.days > 0 && budget.spent_today > 0 && <p className="muted">
            At today’s recorded pace: {Math.floor(Math.max(0, budget.remaining) / budget.spent_today)} more days of spending.
          </p>}
          {budget.days > 0 && budget.daily_left < 2500 && <p className="spend-warning"><CircleAlert size={16} />
            {budget.remaining < 0 ? "You’ve overspent this food budget." : "Today’s available allowance is below ₹25."}</p>}
        </section>
      </div>
      <section className="surface">
        <h2>Spending pace</h2><dl className="acquisition-facts">
          <div><dt>Confirmed over 7 days</dt><dd>{cash(weekly)}</dd></div>
          <div><dt>Daily average this period</dt><dd>{spendRate ? cash(spendRate) : "—"}</dd></div>
          <div><dt>Projected to run out</dt><dd>{projected !== null && projected < budget.days ? projected+" days" : "—"}</dd></div>
        </dl>
        {projected !== null && projected < budget.days && <p className="muted">Projection assumes the current spending pace.</p>}
      </section>
      <div className="analytics-grid">
        <section className="surface"><h2>Spending by category</h2>
          {!distributed.length ? <p className="muted">Categories appear after your first expense.</p> :
            <ul className="category-chart">{distributed.map(({category, amount}) => <li key={category}>
              <div><span>{category}</span><strong>{cash(amount)}</strong></div>
              <div className="meter-track" aria-hidden="true"><span style={{width: amount / budget.spent * 100 + "%"}} /></div></li>)}</ul>}
        </section>
        <section className="surface"><h2><ChartNoAxesCombined size={19} /> Spending trend</h2>
          {!spending.length ? <p className="muted">Daily totals appear once you record spending.</p> :
            <ul className="trend-chart" aria-label="Daily spending in chronological order">{spending.slice(-10).map(([day, amount]) => <li key={day}>
              <div className="bar-track" title={cash(amount)}><div style={{height: amount / maximum * 100 + "%"}} /></div>
              <time dateTime={day}>{dateLabel(day, {day:"numeric"})}</time><span className="sr-only">{cash(amount)}</span>
            </li>)}</ul>}
        </section>
      </div>
    </> : <Blank title="Give your food spending a home">Set a monthly budget or choose a custom period.</Blank>}
    <section className="surface"><div className="section-heading"><h2>Transactions</h2><span className="muted">{rows.length} recorded</span></div>
      <ExpenseRows expenses={rows} onEdit={onEdit} onDelete={onDelete} /></section>
  </>;
}

const units: Record<keyof Nutrients, [string, string]> = {
  calories: ["Energy", "kcal"], protein: ["Protein", "g"], fibre: ["Fibre", "g"], carbs: ["Carbs", "g"], fat: ["Fat", "g"],
};

export function HistoryPage({ history, expenses, today }: { history: History; expenses: Expense[]; today: string }) {
  const [day, setDay] = useState(today);
  const daily = history.daily.find(row => row.day === day);
  const meals = history.logs.filter(log => log.day === day);
  return <>
    <section className="surface nutrition-panel">
      <div className="section-heading"><div><h2>Nutrition from logged meals</h2><p className="muted">Estimated from the portions you recorded.</p></div>
        <label className="day-filter"><span className="sr-only">Nutrition date</span>
          <input type="date" max={today} value={day} onChange={event => setDay(event.target.value || today)} /></label></div>
      <div className="nutrition-grid">{(Object.keys(units) as (keyof Nutrients)[]).map(key => {
        const [label, unit] = units[key];
        const amount = daily?.[key] ?? Math.round(meals.reduce((sum, meal) => sum + meal.nutrition[key], 0) * 10) / 10;
        return <div key={key}><small>{label}</small><strong>{amount} <span>{unit}</span></strong></div>;
      })}</div>
      <div className="nutrition-days" aria-label="Meals logged in the last seven days">{history.daily.map(row =>
        <button className={day === row.day ? "selected" : ""} key={row.day} onClick={() => setDay(row.day)}
          aria-pressed={day === row.day}>
          <span>{dateLabel(row.day, {weekday:"short"})} </span><strong>{row.count}</strong>
          <span className="sr-only"> {row.count === 1 ? "meal" : "meals"} logged on {dateLabel(row.day)}</span>
        </button>)}</div>
    </section>
    <section className="surface"><div className="section-heading"><h2>Meals you logged</h2><span className="muted">{meals.length} meals</span></div>
      {!meals.length ? <Blank title="No meals logged for this date">Find a recipe and record what you ate.</Blank> : <ul className="ledger-rows">{meals.map(meal => <li key={meal.id}>
        <span className="expense-copy"><strong>{meal.meal}</strong><small>{meal.servings} {meal.servings === 1 ? "serving" : "servings"}</small></span>
        <span>{meal.nutrition.calories} kcal</span></li>)}</ul>}
    </section>
    <section className="surface"><h2>Spending that day</h2><ExpenseRows expenses={expenses.filter(expense => expense.day === day)} /></section>
  </>;
}
