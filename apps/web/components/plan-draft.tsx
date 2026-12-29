"use client";

import { ArrowLeft, ArrowRight, CalendarDays, Clock3, Flame, Leaf, Lock, LockOpen, Package, Sparkles, Wallet } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { AsyncForm } from "./common";
import { StepLine } from "./comparison";
import { api, cash, dateLabel, paise, type Nutrients } from "./data";
import { FoodImage } from "./food-image";
import styles from "./food-experience.module.css";

type Settings = { start: string; days: number; until_reset: boolean; slot: string; servings: number; mode: string; cap: number | null; replace: boolean };
type Projection = {
  meals: { day: string; recipe_id: string; name: string; image: string | null; minutes: number; cost: number | null; nutrition: Nutrients }[];
  end: string; skipped: string[]; loose_estimate: number | null;
  shopping: { id: string; name: string; missing: number }[];
};
export type CalendarMeal = {
  day: string; slot: string; recipe_id: string; name: string; servings: number; image: string | null; locked: boolean;
};

export function PlanDraft({ start, onSaved }: { start: string; onSaved: (end: string) => void }) {
  const [show, setShow] = useState(false);
  const [settings, setSettings] = useState<Settings>({ start, days: 3, until_reset: false, slot: "dinner", servings: 1, mode: "pantry", cap: null, replace: false });
  const [preview, setPreview] = useState<Projection>();
  const [reset, setReset] = useState(false);
  const [mode, setMode] = useState("pantry");
  return <section className="surface plan-draft">
    {!show ? <div className={styles.planHero}>
      <div className={styles.planHeroImages}><FoodImage food={{name:"Bisi bele bath",image:"/food/bisi-bele-bath.webp"}} /><FoodImage food={{name:"Lemon chana chaat",image:"/food/lemon-chana-chaat.webp"}} /><FoodImage food={{name:"Banana kettle oats",image:"/food/banana-kettle-oats.webp"}} /></div>
      <div><span className={styles.planEyebrow}><CalendarDays size={15} /> Meal planner</span><h2>Plan a few meals</h2><p className="muted">Turn what’s already in your pantry into a few good meals.</p>
      <button className="button primary" type="button" onClick={() => setShow(true)}><Sparkles size={16} /> Suggest a plan</button></div>
    </div> : <>
      <StepLine titles={["Set your limits", "Review meals"]} step={preview ? 1 : 0} />
      {!preview ? <AsyncForm action={async form => {
        const request = { start, days: Number(form.get("days")) || 7, until_reset: reset, slot: String(form.get("slot")),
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
          <label>Plan for<select name="days" defaultValue={reset ? "reset" : settings.days} onChange={event => setReset(event.target.value === "reset")}>
            <option value={1}>One day</option><option value={3}>Three days</option><option value={5}>Five days</option>
            <option value={7}>A week</option><option value={14}>Two weeks</option><option value="reset">Until budget reset</option>
          </select></label>
          <label>Prioritize<select value={mode} onChange={event => setMode(event.target.value)}>
            <option value="pantry">Pantry only</option><option value="budget">Grocery budget</option><option value="nutrition">Nutrition goal</option>
          </select></label>
          <label>Meal<select name="slot" defaultValue={settings.slot}><option value="breakfast">Breakfast</option><option value="lunch">Lunch</option><option value="dinner">Dinner</option></select></label>
          <label>Servings<input type="number" min={1} max={10} name="servings" defaultValue={settings.servings} required /></label>
          {mode === "budget" && <label>Grocery cap (₹)<input name="cap" type="number" inputMode="decimal" min={0} step=".01"
            defaultValue={settings.cap == null ? undefined : settings.cap / 100} placeholder="Use my remaining budget" /></label>}
        </div>
        <label className="toggle-row"><input name="replace" type="checkbox" defaultChecked={settings.replace} /> Replace unlocked meals in this slot</label>
        <div className="form-actions"><button type="button" className="button secondary" onClick={() => setShow(false)}>Close</button>
          <button className="button primary" disabled={busy}>{busy ? "Checking pantry…" : "Preview plan"} <ArrowRight size={16} /></button></div>
      </>}</AsyncForm> : <AsyncForm action={async () => {
        await api("food/planning/confirm", "POST", { ...settings, accepted: preview.meals.map(row => ({ day: row.day, recipe_id: row.recipe_id })) });
        onSaved(preview.end); setPreview(undefined); setShow(false);
      }}>{busy => <>
        <h2>Suggested meals</h2>
        {preview.meals.length > 0 && <ul className={styles.previewGrid}>{preview.meals.map(row => <li key={row.day} className={styles.previewCard}>
          <div className={styles.previewPhoto}><FoodImage food={row} /><span>{dateLabel(row.day, { weekday: "short", day: "numeric", month: "short" })}</span></div>
          <div className={styles.previewBody}><strong>{row.name}</strong>
          <div className={styles.previewFacts}><span><Clock3 size={14} /> {row.minutes} min</span>{Number.isFinite(row.nutrition.calories) && <span><Flame size={14} /> {Math.round(row.nutrition.calories)} kcal</span>}<span>{row.nutrition.protein} g protein / serving</span></div>
          <span className={styles.previewPrice}>{row.cost === null ? "Cost unknown" : row.cost ? cash(row.cost) + " est." : "Pantry covered"}</span></div>
        </li>)}</ul>}
        {preview.skipped.length > 0 && <p role="status">{preview.skipped.length} {preview.skipped.length === 1 ? "day has" : "days have"} no suitable match.</p>}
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
