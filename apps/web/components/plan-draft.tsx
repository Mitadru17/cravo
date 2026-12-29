"use client";

import { ArrowLeft, ArrowRight, CalendarDays, Clock3, Flame, Leaf, Lock, LockOpen, Package, Sparkles, Wallet } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { AsyncForm } from "./common";
import { StepLine } from "./comparison";
import { api, cash, dateLabel, paise, type Nutrients, type Budget } from "./data";
import { FoodImage } from "./food-image";
import styles from "./food-experience.module.css";

type Settings = { start: string; days: number; until_reset: boolean; slot: string; servings: number; mode: string; cap: number | null; replace: boolean };
type Projection = {
  meals: { day: string; slot: string; nutrition_complete?: boolean; recipe_id: string; name: string; image: string | null; minutes: number; cost: number | null; nutrition: Nutrients }[];
  end: string; skipped: string[]; skipped_slots: {day:string;slot:string}[]; retained: {day:string;slot:string;name:string;locked:boolean}[]; range_adjusted: boolean; budget_period: {starts:string;ends:string} | null; loose_estimate: number | null;
  shopping: { id: string; name: string; missing: number }[];
};
export type CalendarMeal = {
  day: string; slot: string; recipe_id: string; name: string; servings: number; image: string | null; locked: boolean;
};

function dayCount(start: string, end: string) {
  return Math.round((Date.parse(end) - Date.parse(start)) / 86_400_000) + 1;
}
function endDate(start: string, days: number) {
  const date = new Date(start + "T12:00:00Z");
  date.setUTCDate(date.getUTCDate() + days - 1);
  return date.toISOString().slice(0, 10);
}
const slotName = (slot: string) => slot.charAt(0).toUpperCase() + slot.slice(1);

export function PlanDraft({ start, budget, onSaved }: { start: string; budget: Budget | null; onSaved: (end: string) => void }) {
  const [show, setShow] = useState(false);
  const budgetDays = budget ? Math.max(1, Math.min(31, dayCount(start, budget.ends))) : 31;
  const initialDays = Math.min(7, budgetDays);
  const [settings, setSettings] = useState<Settings>({ start, days: initialDays, until_reset: false, slot: "all", servings: 1, mode: budget ? "budget" : "pantry", cap: null, replace: false });
  const [preview, setPreview] = useState<Projection>();
  const [reset, setReset] = useState(false);
  const [mode, setMode] = useState(settings.mode);
  const [daysChoice, setDaysChoice] = useState(String(initialDays));
  const actualDays = reset ? budgetDays : mode === "budget" ? Math.min(Number(daysChoice), budgetDays) : Number(daysChoice);
  return <section className="surface plan-draft">
    {!show ? <div className={styles.planHero}>
      <div className={styles.planHeroImages}><FoodImage food={{name:"Bisi bele bath",image:"/food/bisi-bele-bath.webp"}} /><FoodImage food={{name:"Lemon chana chaat",image:"/food/lemon-chana-chaat.webp"}} /><FoodImage food={{name:"Banana kettle oats",image:"/food/banana-kettle-oats.webp"}} /></div>
      <div><span className={styles.planEyebrow}><CalendarDays size={15} /> Meal planner</span><h2>Plan a few meals</h2><p className="muted">Build breakfast, lunch and dinner around your pantry, budget and preferences.</p>
      <button className="button primary" type="button" onClick={() => setShow(true)}><Sparkles size={16} /> Suggest a plan</button></div>
    </div> : <>
      <StepLine titles={["Set your limits", "Review meals"]} step={preview ? 1 : 0} />
      {!preview ? <AsyncForm action={async form => {
        const request = { start, days: actualDays, until_reset: reset, slot: String(form.get("slot")),
          servings: Number(form.get("servings")), mode, cap: paise(form.get("cap")), replace: form.has("replace") };
        setSettings(request);
        setPreview(await api<Projection>("food/planning/preview", "POST", request));
      }}>{busy => <>
        <span className={styles.shelfHeading}><h3>What matters most?</h3></span>
        <div className={styles.planModes} aria-label="Plan priorities">
          {([["pantry","Use the pantry",Package],["budget","Save money",Wallet],["nutrition","Nutrition goal",Leaf]] as const).map(([value,label,Icon]) =>
            <button type="button" key={value} aria-pressed={mode === value} onClick={() => setMode(value)}><Icon size={22} /><span>{label}</span></button>)}
        </div>
        <div className="fields">
          <label>Plan for<select name="days" value={reset ? "reset" : daysChoice} onChange={event => {
            setReset(event.target.value === "reset"); if (event.target.value !== "reset") setDaysChoice(event.target.value);
          }}>
            {Array.from(new Set([1, 3, 5, 7, 14, initialDays, budgetDays])).filter(value => value <= 31).sort((a,b) => a-b).map(value =>
              <option key={value} value={value}>{value === 1 ? "One day" : value === 7 ? "A week" : value + " days"}</option>)}
            {budget && <option value="reset">Until budget reset</option>}
          </select></label>
          <label>Prioritize<select value={mode} onChange={event => setMode(event.target.value)}>
            <option value="pantry">Pantry only</option><option value="budget">Grocery budget</option><option value="nutrition">Nutrition goal</option>
          </select></label>
          <label>Meal<select name="slot" defaultValue={settings.slot}><option value="all">All three meals</option><option value="breakfast">Breakfast</option><option value="lunch">Lunch</option><option value="dinner">Dinner</option></select></label>
          <label>Servings per meal<input type="number" min={1} max={10} name="servings" defaultValue={settings.servings} required /></label>
          {mode === "budget" && <label>Grocery cap (₹)<input name="cap" type="number" inputMode="decimal" min={0} step=".01"
            defaultValue={settings.cap == null ? undefined : settings.cap / 100} placeholder="Use my remaining budget" /></label>}
        </div>
        <div className={styles.planRange}>
          <strong>{dateLabel(start, {day:"numeric",month:"short",year:"numeric"})} – {dateLabel(endDate(start, actualDays), {day:"numeric",month:"short",year:"numeric"})}</strong>
          <small>{actualDays} {actualDays === 1 ? "day" : "days"} · {budget ? "Budget: " + dateLabel(budget.starts) + " – " + dateLabel(budget.ends) + " · " + cash(Math.max(0,budget.remaining)) + " remaining" : "No budget covers this start date"}</small>
          {mode === "budget" && !reset && Number(daysChoice) > budgetDays && <small>Shortened to the end of your current budget. Choose nutrition or pantry mode to plan beyond it.</small>}
        </div>
        <label className="toggle-row"><input name="replace" type="checkbox" defaultChecked={settings.replace} /> Replace existing unlocked meals (locked meals stay)</label>
        <div className="form-actions"><button type="button" className="button secondary" onClick={() => setShow(false)}>Close</button>
          <button className="button primary" disabled={busy}>{busy ? "Checking pantry…" : "Preview plan"} <ArrowRight size={16} /></button></div>
      </>}</AsyncForm> : <AsyncForm action={async () => {
        await api("food/planning/confirm", "POST", { ...settings, accepted: preview.meals.map(row => ({ day: row.day, slot: row.slot, recipe_id: row.recipe_id })) });
        onSaved(preview.end); setPreview(undefined); setShow(false);
      }}>{busy => <>
        <h2>Suggested meals</h2>
        <p className="muted">{dateLabel(settings.start)} – {dateLabel(preview.end)} · {preview.meals.length} new meals · {preview.retained.length} existing meals kept. No spending or pantry changes occur when you confirm.</p>
        {preview.range_adjusted && <p role="status">The range was shortened to your budget end date.</p>}
        {preview.meals.length > 0 && <ul className={styles.previewGrid}>{preview.meals.map(row => <li key={row.day + row.slot} className={styles.previewCard}>
          <div className={styles.previewPhoto}><FoodImage food={row} /><span>{dateLabel(row.day, { weekday: "short", day: "numeric", month: "short" })} · {slotName(row.slot)}</span></div>
          <div className={styles.previewBody}><strong>{row.name}</strong>
          <div className={styles.previewFacts}><span><Clock3 size={14} /> {row.minutes} min</span>{Number.isFinite(row.nutrition.calories) && <span><Flame size={14} /> {row.nutrition_complete === false ? "Partial: " : ""}{Math.round(row.nutrition.calories)} kcal</span>}<span>{row.nutrition.protein} g protein / serving</span></div>
          <span className={styles.previewPrice}>{row.cost === null ? "Cost unknown" : row.cost ? cash(row.cost) + " est." : "Pantry covered"}</span></div>
        </li>)}</ul>}
        {preview.retained.length > 0 && <details><summary>{preview.retained.length} existing meals kept</summary><ul className="work-rows">{preview.retained.map(row =>
          <li key={row.day + row.slot}><span>{dateLabel(row.day)} · {slotName(row.slot)} · {row.name}</span>{row.locked && <strong>Locked</strong>}</li>)}</ul></details>}
        {preview.skipped_slots.length > 0 && <details open><summary>{preview.skipped_slots.length} meal slots have no suitable match</summary>
          <p className="muted">These slots stay empty rather than exceeding your limits.</p>
          <ul className="work-rows">{preview.skipped_slots.map(row => <li key={row.day + row.slot}>{dateLabel(row.day)} · {slotName(row.slot)}</li>)}</ul></details>}
        <p className="muted">Loose-quantity grocery estimate {preview.loose_estimate == null ? "unavailable" : cash(preview.loose_estimate)}. Whole-pack checkout may differ.</p>
        {preview.shopping.length > 0 && <details><summary>Consolidated ingredients to buy</summary><ul className="work-rows">{preview.shopping.map(row =>
          <li key={row.id}><span>{row.name}</span><strong>{row.missing} g</strong></li>)}</ul></details>}
        <div className="form-actions">
          <button type="button" className="button secondary" onClick={() => setPreview(undefined)} disabled={busy}><ArrowLeft size={16} /> Back</button>
          <button className="button primary" disabled={busy || !preview.meals.length}>{busy ? "Saving…" : "Confirm plan"}</button>
        </div>
      </>}</AsyncForm>}
    </>}
  </section>;
}

export function CalendarRow({ meal, onSaved }: { meal: CalendarMeal; onSaved: (message: string) => void }) {
  const [move, setMove] = useState(false);
  const path = meal.day + "/" + meal.slot;
  return <li className={"calendar-row " + styles.calendarCard}>
    <FoodImage food={meal} />
    <div><Link href={"/recipes?recipe=" + meal.recipe_id}><strong>{meal.name}</strong></Link>
      <small>{meal.slot} · {meal.servings} {meal.servings === 1 ? "serving" : "servings"}</small>
      <Link href={"/recipes?recipe=" + meal.recipe_id + "&cook=1"} className="text-button">Start cooking</Link></div>
    <div className="calendar-actions">
      <AsyncForm action={async () => {
        await api("food/planning/" + path + "/lock", "PUT", { locked: !meal.locked });
        onSaved(meal.locked ? "Meal unlocked." : "Meal locked.");
      }}>{busy => <button className="text-button" disabled={busy}>{meal.locked ? <Lock size={15} /> : <LockOpen size={15} />}{meal.locked ? "Unlock" : "Lock"}</button>}</AsyncForm>
      {!meal.locked && <><button className="text-button" onClick={() => setMove(!move)}>{move ? "Cancel move" : "Move"}</button>
        <Link className="text-button" href={`/plan?recipe=${meal.recipe_id}&when=${meal.day}&slot=${meal.slot}`}>Edit</Link>
        <AsyncForm action={async () => { await api("food/plan/" + path, "DELETE"); onSaved("Meal removed from your plan."); }}>
          {busy => <button className="text-button danger" disabled={busy}>Remove</button>}</AsyncForm></>}
    </div>
    {move && !meal.locked && <AsyncForm className="calendar-move" action={async form => {
      await api("food/planning/" + path + "/move", "POST", { day: form.get("day"), slot: form.get("slot") });
      setMove(false); onSaved("Meal moved.");
    }}>{busy => <><div className="fields"><label>Move to date<input type="date" name="day" defaultValue={meal.day} required /></label>
      <label>New meal slot<select name="slot" defaultValue={meal.slot}><option value="breakfast">Breakfast</option><option value="lunch">Lunch</option><option value="dinner">Dinner</option></select></label></div>
      <button className="button primary" disabled={busy}>Confirm move</button></>}</AsyncForm>}
  </li>;
}
