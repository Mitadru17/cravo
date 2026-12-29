"use client";

import { ArrowDownLeft, CalendarDays, ChartNoAxesCombined, CircleAlert, Pencil, Plus, Trash2, Wallet, ChevronDown, Flame, Utensils, ArrowUpRight, ShoppingBasket, Store, CookingPot, Truck, Coffee, CircleDollarSign } from "lucide-react";
import { useState } from "react";
import { motion, useReducedMotion } from "motion/react";
import Link from "next/link";
import Image from "next/image";
import { InsightRing, insightColors } from "./insight-chart";
import { foodPhoto } from "./food-photos";
import chartStyles from "./ledger-chart.module.css";
import { Blank } from "./common";
import { cash, categories, dateLabel, type Budget, type Budgets, type Expense, type History } from "./data";
import { NutritionSummary, nutritionForDate } from "./nutrition";

export function BudgetMeter({ budget, period }: { budget: Budget; period?:string }) {
  const percent = budget.allocated>0 ? Math.round(budget.spent / budget.allocated * 100) : 0;
  const [ringView,setRingView] = useState<"used" | "remaining">("used");
  const remaining=ringView==="remaining";
  const amount=remaining?Math.max(0,budget.remaining):budget.spent;
  const ringPercent=remaining?Math.max(0,100-percent):percent;
  return <div className={`${chartStyles.budgetMeter} ${period ? chartStyles.dashboardMeter : ""}`}>
    <InsightRing continuous segments={[{value:amount,color:remaining?"#50803c":"var(--ring-accent, #b91858)"}]} total={budget.allocated}
      label={remaining?"Food budget remaining":"Food budget used"} progress={{value:ringPercent,text:ringPercent + (remaining?"% remaining":"% used")}}>
      <strong>{ringPercent}%</strong><small>{remaining?"remaining":"used"}</small>
    </InsightRing>
    <div className={chartStyles.budgetKey}>
      <div className={chartStyles.ringModes} aria-label="Budget ring view">
        <button type="button" aria-pressed={!remaining} onClick={()=>setRingView("used")}>Used</button>
        <button type="button" aria-pressed={remaining} onClick={()=>setRingView("remaining")}>Remaining</button>
      </div>
      {period && <div className={chartStyles.balanceGroup}><small>Remaining · {period}</small><strong className="today-balance">{cash(budget.remaining)}</strong></div>}
      <span><i style={{background:"var(--ring-accent, #b91858)"}} />Spent <strong>{cash(budget.spent)}</strong></span>
      <span><i />{period ? "Allocated" : budget.remaining >= 0 ? "Remaining" : "Overspent"} <strong>{cash(period ? budget.allocated : Math.abs(budget.remaining))}</strong></span>
    </div>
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
  const [activeCategory, setCategory] = useState<string | null>(null);
  const [activeDate, setDate] = useState<string | null>(null);
  const budget = budgets.periods.find(period => period.id === selection) ?? budgets.active ?? budgets.periods[0];
  const rows = expenses.filter(expense => expense.budget_id === budget?.id);
  const lastDay = budget && budget.ends < budgets.today ? budget.ends : budgets.today;
  const selectedDate = activeDate && budget && activeDate >= budget.starts && activeDate <= lastDay ? activeDate : null;
  const scopedRows = selectedDate ? rows.filter(row => row.day === selectedDate) : rows;
  const distributed = categories.map(category => ({
    category, amount: scopedRows.filter(row => row.category === category).reduce((sum, row) => sum + row.amount, 0),
  })).filter(item => item.amount);
  const selectedCategory = distributed.some(item => item.category === activeCategory) ? activeCategory : null;
  const dayMs = (day: string) => Date.parse(day + "T12:00:00Z");
  const shift = (day: string, days: number) => new Date(dayMs(day) + days * 86_400_000).toISOString().slice(0,10);
  const sumRows = (items: Expense[]) => items.reduce((sum, row) => sum + row.amount, 0);
  const dayTotals = rows.reduce<Record<string, number>>((sum, row) => {
    sum[row.day] = (sum[row.day] ?? 0) + row.amount; return sum;
  }, {});
  // Include days without expenses. A selected earlier date anchors an older
  // ten-day window, so any recorded or empty date can be reviewed.
  const trendEnd = selectedDate && selectedDate < shift(lastDay,-9) ? selectedDate : lastDay;
  const trendStart = budget && budget.starts > shift(trendEnd,-9) ? budget.starts : shift(trendEnd,-9);
  const trendCount = budget ? Math.max(0, Math.round((dayMs(trendEnd)-dayMs(trendStart))/86_400_000)+1) : 0;
  const spending = Array.from({length:trendCount}, (_, i) => {
    const date = shift(trendStart,i);
    return [date, dayTotals[date] ?? 0] as const;
  });
  const selectedTotal = selectedDate ? (dayTotals[selectedDate] ?? 0) : 0;
  const selectedCount = selectedDate ? scopedRows.length : 0;
  // A historical figure reflects confirmed spending through that date using
  // the current allocation/cap; it is not a stored historical budget version.
  const spentThroughDate = selectedDate ? sumRows(rows.filter(row=>row.day<=selectedDate)) : 0;
  const daysAtDate = selectedDate && budget ? Math.round((dayMs(budget.ends)-dayMs(selectedDate))/86_400_000)+1 : 0;
  const beforeDate = budget ? budget.allocated - spentThroughDate + selectedTotal : 0;
  const flexibleAtDate = daysAtDate ? Math.floor(Math.max(0,beforeDate) / daysAtDate) : 0;
  const dailyAtDate = budget?.daily_limit != null ? Math.min(flexibleAtDate,budget.daily_limit) : flexibleAtDate;
  const dailyLeftAtDate = Math.max(0,dailyAtDate-selectedTotal);
  const scopedBudget = budget && selectedDate ? {
    ...budget, spent:spentThroughDate, remaining:budget.allocated-spentThroughDate,
    spent_today:selectedTotal, days:daysAtDate, allowance:flexibleAtDate, daily_left:dailyLeftAtDate,
  } : budget;
  const referenceDay = selectedDate ?? budgets.today;
  const week = shift(referenceDay,-6);
  const weekly = sumRows((selectedDate ? rows : expenses).filter(row=>row.day >= week && row.day <= referenceDay));
  const elapsed = budget ? Math.max(1,Math.floor((dayMs(referenceDay)-dayMs(budget.starts))/86_400_000)+1) : 1;
  const spendRate = scopedBudget?.days && scopedBudget.spent > 0 ? Math.round(scopedBudget.spent/elapsed) : 0;
  const projected = spendRate && scopedBudget ? Math.ceil(Math.max(0,scopedBudget.remaining)/spendRate) : null;
  const maximum = Math.max(1, ...spending.map(([, amount]) => amount));
  const total = distributed.reduce((sum, item) => sum + item.amount, 0);
  const highlighted = distributed.find(item => item.category === selectedCategory);
  const chartRows = scopedRows.filter(row => !selectedCategory || row.category === selectedCategory);
  const categoryIcons = [ShoppingBasket, Coffee, Store, CookingPot, Truck, CircleDollarSign];
  return <>
    <div className="page-actions">
      <label className="period-filter"><CalendarDays size={17} /><span className="sr-only">Budget period</span>
        <select value={budget?.id ?? ""} onChange={event => {setSelection(Number(event.target.value));setCategory(null);setDate(null);}}>
          {!budget && <option value="">No periods yet</option>}{budgets.periods.map(period =>
            <option key={period.id} value={period.id}>{dateLabel(period.starts)} – {dateLabel(period.ends, {day:"numeric",month:"short",year:"numeric"})}</option>)}
        </select></label>
      <div className="form-actions"><button className="button secondary" onClick={onBudget}><Wallet size={17} />{budgets.active ? "Manage budget" : "Set budget"}</button>
        <button className="button primary" onClick={onExpense}><Plus size={18} /> Add expense</button></div>
    </div>
    {budget && scopedBudget ? <>
      {budget.starts <= lastDay && <div className={chartStyles.budgetDateBar}>
        <div><strong>{selectedDate ? "Reviewing " + dateLabel(selectedDate, {day:"numeric",month:"long",year:"numeric"}) : "Reviewing entire budget period"}</strong>
          <small className="muted">{selectedDate ? "Charts and transactions reflect this date." : "Choose any date, including days with no spending."}</small></div>
        <label><span>Spending date</span><input type="date" aria-label="Spending date" min={budget.starts} max={lastDay} value={selectedDate ?? ""}
          onChange={event=>{setDate(event.target.value || null);setCategory(null);}} /></label>
        {selectedDate && <button className="button secondary" type="button" onClick={()=>{setDate(null);setCategory(null);}}>Whole period</button>}
      </div>}
      <div className="finance-overview">
        <section className="finance-total" aria-label="Budget balance">
          <p>{selectedDate ? "Budget remaining after " + dateLabel(selectedDate) : "Remaining food budget"}</p><strong data-testid="view-budget-balance">{cash(scopedBudget.remaining)}</strong>
          <span>{cash(budget.allocated)} allocated for this period</span><BudgetMeter budget={scopedBudget} />
          {selectedDate && <div className={chartStyles.periodBalance}><span>Current period balance</span><strong data-testid="current-period-balance">{cash(budget.remaining)}</strong></div>}
          {selectedDate && <small>Calculated from confirmed expenses through this date, using current budget settings.</small>}
        </section>
        <section className="surface finance-side" aria-label="Daily spending room"><h2>{selectedDate ? "Spending room · " + dateLabel(selectedDate) : "Daily spending room"}</h2>
          {selectedDate ? <>
            <dl><div><dt>Confirmed spending that day</dt><dd>{cash(selectedTotal)}</dd></div>
              <div><dt>{selectedDate === budgets.today ? "Available today" : "Estimated allowance left that day"}</dt><dd>{cash(selectedDate === budgets.today ? budget.daily_left : dailyLeftAtDate)}</dd></div>
              <div><dt>Estimated daily allowance</dt><dd>{cash(dailyAtDate)}</dd></div>
              <div><dt>Days left including this day</dt><dd>{daysAtDate}</dd></div>
              {budget.daily_limit != null && <div><dt>Personal daily cap</dt><dd>{cash(budget.daily_limit)}</dd></div>}</dl>
            <p className="muted">{selectedCount} {selectedCount === 1 ? "transaction" : "transactions"} · historical allowances are estimates using your current allocation and cap.</p>
          </> : <>
            <dl><div><dt>Available today</dt><dd>{budget.days ? cash(budget.daily_left) : "Not current"}</dd></div>
              <div><dt>Flexible daily average</dt><dd>{budget.days ? cash(budget.allowance) : "—"}</dd></div>
              <div><dt>Days remaining</dt><dd>{budget.days}</dd></div>
              {budget.daily_limit != null && <div><dt>Personal daily cap</dt><dd>{cash(budget.daily_limit)}</dd></div>}</dl>
            {budget.days > 0 && budget.spent_today > 0 && <p className="muted">
              At today’s recorded pace: {Math.floor(Math.max(0, budget.remaining) / budget.spent_today)} more days of spending.
            </p>}
            {budget.days > 0 && budget.daily_left < 2500 && <p className="spend-warning"><CircleAlert size={16} />
              {budget.remaining < 0 ? "You’ve overspent this food budget." : "Today’s available allowance is below ₹25."}</p>}
          </>}
        </section>
      </div>
      <section className="surface">
        <h2>Spending pace{selectedDate ? " through " + dateLabel(selectedDate) : ""}</h2><dl className="acquisition-facts">
          <div><dt>Confirmed over 7 days</dt><dd>{cash(weekly)}</dd></div>
          <div><dt>{selectedDate ? "Daily average through date" : "Daily average this period"}</dt><dd>{spendRate ? cash(spendRate) : "—"}</dd></div>
          <div><dt>Projected to run out</dt><dd>{!selectedDate && projected !== null && projected < budget.days ? projected+" days" : "—"}</dd></div>
        </dl>
        {!selectedDate && projected !== null && projected < budget.days && <p className="muted">Projection assumes the current spending pace.</p>}
      </section>
      <div className="analytics-grid">
        <section className="surface" aria-label="Spending by category"><h2>Spending by category</h2><p className="muted">{selectedDate ? dateLabel(selectedDate, {day:"numeric",month:"long"}) + " · confirmed expenses" : "Entire budget period"}</p>
          {!distributed.length ? <p className="muted">{selectedDate ? "No spending recorded for this date." : "Categories appear after your first expense."}</p> :
            <div className={chartStyles.categoryLayout}>
              <InsightRing segments={distributed.map(({amount,category}) => ({value:amount,color:insightColors[categories.indexOf(category)],muted:!!selectedCategory && category !== selectedCategory}))}
                total={total} label={`Spending by category: ${distributed.map(item => item.category + " " + cash(item.amount)).join(", ")}`}>
                <strong>{cash(highlighted?.amount ?? total)}</strong><small>{highlighted?.category ?? "Total spent"}</small>
              </InsightRing>
              <div className={chartStyles.categoryList} aria-label="Filter transactions by category">{distributed.map(({category,amount}) => {
                const index = categories.indexOf(category); const Icon = categoryIcons[index];
                return <button type="button" aria-pressed={selectedCategory === category} onClick={() => setCategory(selectedCategory === category ? null : category)} key={category}>
                  <span className={chartStyles.categoryIcon} style={{color:insightColors[index]}}><Icon size={17} /></span>
                  <span>{category}<small>{Math.round(amount / total * 100)}%</small></span><strong>{cash(amount)}</strong>
                </button>;
              })}</div>
            </div>}
        </section>
        <section className="surface" aria-label="Spending trend"><h2><ChartNoAxesCombined size={19} /> Spending trend</h2>
          {!spending.length ? <p className="muted">This budget period has not started.</p> :
            <><p className={chartStyles.chartHint}>{dateLabel(trendStart)} – {dateLabel(trendEnd)} · tap any day to review it.</p>
              {selectedDate && <p className={chartStyles.dayTotal} role="status"><strong>{cash(selectedTotal)}</strong><span>{dateLabel(selectedDate)} · {selectedCount} {selectedCount === 1 ? "transaction" : "transactions"}</span></p>}
              <div className={chartStyles.trendChart} aria-label="Daily spending in chronological order">{spending.map(([day, amount]) => <button type="button" key={day}
                aria-label={`${dateLabel(day)}: ${cash(amount)}`} aria-pressed={selectedDate === day}
                onClick={() => {setDate(selectedDate === day ? null : day);setCategory(null);}}>
                <span className={chartStyles.barValue}>{cash(amount)}</span>
                <span className={chartStyles.barTrack}><span style={{height:amount / maximum * 100 + "%"}} /></span>
                <time dateTime={day}>{dateLabel(day, {day:"numeric",month:"short"})}</time>
              </button>)}</div></>}
        </section>
      </div>
    </> : <Blank title="Give your food spending a home">Set a monthly budget or choose a custom period.</Blank>}
    <section className="surface"><div className="section-heading"><h2>Transactions</h2><span className="muted">{chartRows.length} recorded</span></div>
      {(selectedCategory || selectedDate) && <div className={chartStyles.filterBar}><span>{[selectedDate && dateLabel(selectedDate),selectedCategory].filter(Boolean).join(" · ")}</span><button type="button" className="text-button" onClick={() => {setCategory(null);setDate(null);}}>Clear chart filter</button></div>}
      <ExpenseRows expenses={chartRows} onEdit={onEdit} onDelete={onDelete} /></section>
  </>;
}

export function HistoryPage({ history, expenses, today, target, onTarget, onExpense, onEdit, onDelete }: { history: History; expenses: Expense[]; today: string; target: number | null; onTarget:()=>void; onExpense:()=>void; onEdit:(expense:Expense)=>void; onDelete:(expense:Expense)=>void }) {
  const [tab,setTab] = useState<"nutrition"|"spending">("nutrition");
  const reduced = useReducedMotion();
  const [selectedDay, setDay] = useState<string | null>(null);
  const day = selectedDay ?? today;
  const daily = nutritionForDate(history, day);
  const meals = history.logs.filter(log => log.day === day);
  const maxCalories = Math.max(1, ...history.daily.map(row => row.calories));
  const [expanded, setExpanded] = useState<number | null>(null);
  return <>
    <div className={chartStyles.activityTabs} aria-label="Activity sections">
      <motion.button whileTap={reduced ? undefined : {scale:.96}} type="button" aria-pressed={tab === "nutrition"} onClick={()=>setTab("nutrition")}><Flame size={19} /> Nutrition</motion.button>
      <motion.button whileTap={reduced ? undefined : {scale:.96}} type="button" aria-pressed={tab === "spending"} onClick={()=>setTab("spending")}><Wallet size={19} /> Spending</motion.button>
    </div>
    {tab === "nutrition" ? <motion.div className={chartStyles.activityPane} key="nutrition" initial={reduced ? false : {opacity:0,y:6}} animate={{opacity:1,y:0}} transition={{duration:reduced ? 0 : .22}}>
    <section className="surface nutrition-panel">
      <div className="section-heading"><div><h2>Nutrition from logged meals</h2><p className="muted">Estimated from the portions you recorded.</p></div>
        <label className="day-filter"><span className="sr-only">Nutrition date</span>
          <input type="date" max={today} value={day} onChange={event => {setDay(event.target.value || today);setExpanded(null);}} /></label></div>
      <NutritionSummary summary={daily} target={day === today ? target : null} showTarget={day === today} onTarget={onTarget} />
      <div className={chartStyles.historyHeader}><h3>Last 7 days · energy</h3><small>Tap a day</small></div>
      <div className={chartStyles.historyChart} aria-label="Calories logged in the last seven days">{history.daily.map(row =>
        <button key={row.day} onClick={() => {setDay(row.day);setExpanded(null);}} aria-label={`${dateLabel(row.day)} · ${row.calories} kcal · ${row.count} meals`} aria-pressed={day === row.day}>
          <strong>{Math.round(row.calories)}</strong><span className={chartStyles.barTrack}><span style={{height:row.calories / maxCalories * 100 + "%"}} /></span>
          <span>{dateLabel(row.day,{weekday:"short"})}</span><small>{row.count} meals</small>
        </button>)}</div>
    </section>
    <section className="surface"><div className="section-heading"><div><h2>Meals you logged</h2><span className="muted">{meals.length} meals · {dateLabel(day)}</span></div>
      <Link href="/recipes" className="button secondary"><Plus size={16} /> Log a meal</Link></div>
      {!meals.length ? <Blank title="No meals logged for this date">Find a recipe and record what you ate.</Blank> :
        <div className={chartStyles.mealLog}>{meals.map(meal => {
          const photo = foodPhoto(meal.meal);
          return <article key={meal.id} className={chartStyles.mealRecord}>
            <button type="button" className={chartStyles.mealButton} aria-expanded={expanded === meal.id} aria-controls={`meal-log-${meal.id}`} onClick={() => setExpanded(expanded === meal.id ? null : meal.id)}>
              <span className={chartStyles.mealPhoto}><Image src={photo.src} alt="" fill sizes="88px" unoptimized /></span>
              <span className={chartStyles.mealName}><strong>{meal.meal}</strong><small>{meal.servings} {meal.servings === 1 ? "serving" : "servings"} · {photo.label}</small></span>
              <span className={chartStyles.mealEnergy}><Flame size={16} /><strong>{Math.round(meal.nutrition.calories)} kcal</strong>{meal.nutrition_complete !== true && <small>Estimate incomplete</small>}</span>
              <ChevronDown size={18} className={chartStyles.disclosure} />
            </button>
            <div id={`meal-log-${meal.id}`} hidden={expanded !== meal.id} className={chartStyles.mealDetails}>
              <dl>{(["protein","carbs","fat","fibre"] as const).map((key,index)=><div key={key}><dt><i style={{background:insightColors[index]}} />{key}</dt><dd>{meal.nutrition[key]} g</dd></div>)}</dl>
              <span className="muted"><Utensils size={14} /> Nutrition from confirmed portions{meal.nutrition_complete !== true ? " (partial data)" : ""}.</span>
              <Link href="/recipes" className="text-button">Find another meal <ArrowUpRight size={15} /></Link>
            </div>
          </article>;
        })}</div>}
    </section>
    </motion.div> : <motion.div className={chartStyles.activityPane} key="spending" initial={reduced ? false : {opacity:0,y:6}} animate={{opacity:1,y:0}} transition={{duration:reduced ? 0 : .22}}>
      <section className="surface"><div className="section-heading"><div><h2>Spending that day</h2><p className="muted">{cash(expenses.filter(expense=>expense.day===day).reduce((sum,expense)=>sum+expense.amount,0))} recorded</p></div>
        <label className="day-filter"><span className="sr-only">Expense date</span><input type="date" max={today} value={day} onChange={event=>setDay(event.target.value || today)} /></label></div>
        <div className="activity-actions"><button type="button" className="button primary" onClick={onExpense}><Plus size={16} /> Log expense</button>
          <Link className="button secondary" href="/budget"><Wallet size={16} /> Food budget</Link></div>
        <ExpenseRows expenses={expenses.filter(expense => expense.day === day)} onEdit={onEdit} onDelete={onDelete}/></section>
    </motion.div>}
  </>;
}
