"use client";

import { CalendarDays, Check, ChevronDown, CookingPot, Ellipsis, HandCoins, ShoppingBasket, Soup, Utensils, Bike } from "lucide-react";
import { useId, useRef, useState } from "react";
import { DayPicker } from "react-day-picker";
import "react-day-picker/style.css";
import { AsyncForm } from "./common";
import { api, categories, dateLabel, paise, type Category, type Expense } from "./data";
import styles from "./expense-form.module.css";

const icons = { Groceries: ShoppingBasket, Canteen: Soup, "Eating out": Utensils, "Home cooking": CookingPot, Delivery: Bike, Other: Ellipsis };
const presets = [50, 100, 200, 500];

// Build local calendar dates from the Indian date string: never UTC-convert a civil day.
function calendarDate(value: string) {
  const [year, month, day] = value.split("-").map(Number);
  return new Date(year, month - 1, day, 12);
}
function dayString(date: Date) {
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()].map(part => String(part).padStart(2, "0")).join("-");
}

function ExpenseDate({ today, value, onChange }: { today: string; value: string; onChange: (day: string) => void }) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const lastDay = calendarDate(today);
  const yesterdayDate = calendarDate(today);
  yesterdayDate.setDate(yesterdayDate.getDate() - 1);
  const yesterday = dayString(yesterdayDate);
  function select(day: string) {
    onChange(day);
    setOpen(false);
    trigger.current?.focus();
  }
  return <fieldset className={styles.date}>
    <legend>Date</legend>
    <input name="day" type="hidden" value={value} />
    <div className={styles.dateRow}>
      <button type="button" className={styles.quick} aria-pressed={value === today} onClick={() => select(today)}>Today</button>
      <button type="button" className={styles.quick} aria-pressed={value === yesterday} onClick={() => select(yesterday)}>Yesterday</button>
      <button type="button" ref={trigger} className={styles.dateTrigger} onClick={() => setOpen(!open)}
        aria-expanded={open} aria-controls={id} aria-label={"Choose expense date, " + dateLabel(value, { day: "numeric", month: "long", year: "numeric" })}>
        <CalendarDays size={17} aria-hidden="true" /><span>{dateLabel(value, { day: "numeric", month: "short" })}</span><ChevronDown size={14} aria-hidden="true" />
      </button>
    </div>
    {open && <div className={styles.calendar} id={id} onKeyDown={event => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        setOpen(false);
        trigger.current?.focus();
      }
    }}>
      <DayPicker mode="single" required selected={calendarDate(value)} defaultMonth={calendarDate(value)}
        today={lastDay} endMonth={lastDay} disabled={{ after: lastDay }} weekStartsOn={1} autoFocus
        onSelect={date => select(dayString(date))} aria-label="Expense date calendar" role="application" navLayout="after" />
      <small>Choose any date through today.</small>
    </div>}
  </fieldset>;
}

export function ExpenseForm({ expense, suggested, today, onSaved }: { expense?: Expense; suggested?: number | null; today: string; onSaved: () => void }) {
  const requestKey = useRef("");
  const [amount, setAmount] = useState(String(expense ? expense.amount / 100 : suggested != null ? suggested / 100 : ""));
  const [category, setCategory] = useState<Category>(expense?.category ?? "Groceries");
  const [day, setDay] = useState(expense?.day ?? today);
  return <AsyncForm className={styles.form} action={async form => {
    const body = { label: form.get("label"), category: form.get("category"), amount: paise(form.get("amount")), day: form.get("day") };
    requestKey.current ||= crypto.randomUUID();
    await api(expense ? "expenses/" + expense.id : "expenses", expense ? "PUT" : "POST",
      expense ? body : { ...body, request_key: requestKey.current });
    onSaved();
  }}>{busy => <>
    <section className={styles.amountCard}>
      <label htmlFor="expense-amount">Amount (₹)</label>
      <div className={styles.amountRow}>
        <span aria-hidden="true">₹</span>
        <input id="expense-amount" data-initial-focus name="amount" type="number" inputMode="decimal" min=".01" max="100000" step=".01" required
          value={amount} onChange={event => setAmount(event.target.value)} placeholder="0" />
      </div>
      <div className={styles.presets} aria-label="Quick amounts">
        {presets.map(preset => <button type="button" key={preset} className={styles.quick} aria-pressed={Number(amount) === preset}
          onClick={() => setAmount(String(preset))}>₹{preset}</button>)}
      </div>
    </section>
    <fieldset>
      <legend>Category</legend>
      <div className={styles.categories}>
        {categories.map(item => {
          const Icon = icons[item];
          return <label key={item} className={styles.category}>
            <input type="radio" name="category" value={item} checked={category === item} onChange={() => setCategory(item)} />
            <Icon size={21} strokeWidth={1.8} aria-hidden="true" />
            <span>{item}</span>{category === item && <Check className={styles.tick} size={13} aria-hidden="true" />}
          </label>;
        })}
      </div>
    </fieldset>
    <label>What did you buy?<input name="label" required maxLength={100} defaultValue={expense?.label} placeholder="e.g. Campus lunch" /></label>
    <ExpenseDate today={today} value={day} onChange={setDay} />
    <button className={"button primary " + styles.submit} disabled={busy}><HandCoins size={19} aria-hidden="true" />{busy ? "Recording…" : expense ? "Save changes" : "Record expense"}</button>
  </>}</AsyncForm>;
}
