"use client";

import { ArrowRight, CircleCheck, Clock, Beef, Egg, GitCompareArrows, Leaf, Mic, Scale, SlidersHorizontal, Sparkles, Square, Utensils, Wallet, Zap, ChefHat, ShoppingBag, Coffee, BatteryLow, Smile, Flame, type LucideIcon } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Alert, AsyncForm, MealList } from "./common";
import { CompareResult, type Comparison } from "./comparison";
import { api, cash, diets, paise, type Meal } from "./data";
import { FoodSkeleton, RecipeCard } from "./discover";
import { dadiCue, speechLocale, useDadiPreferences } from "./dadi-settings";
import { navPaths, type Action } from "./phase3-data";
import { useDictation } from "./voice";
import styles from "./intent-controls.module.css";

type TaskResult = {message:string; actions:Action[]; result?:{meals:Meal[]}};
const taskRequest = /^(?:(?:please )?(?:log|record|add|open|show|scan|set|edit|update|clear|delete)\b|how much (?:did i spend|have i spent|is left)\b|how many (?:calories|kcal)\b)/i;

type Decision = {
  choices: { meal: Meal; comparison: Comparison; recommended: Comparison["options"][number] | null; conditional: boolean; reason?: string }[];
  cap: number | null; minutes: number; question: string | null; notice: string | null;
  explanation_source?: "template" | "gemini" | "ollama" | "openrouter";
  pantry_only?: boolean;
  requested_cap?: number | null;
  daily_cap?: number | null;
};

export function MealIntent({ onMeal, onExpense }: { onMeal: (meal: Meal) => void; onExpense: (amount:number|null) => void }) {
  const incoming = useSearchParams().get("q") ?? "";
  return <MealIntentForm key={incoming} initial={incoming} onMeal={onMeal} onExpense={onExpense} />;
}

function MealIntentForm({ onMeal, onExpense, initial }: { onMeal: (meal: Meal) => void; onExpense: (amount:number|null) => void; initial: string }) {
  const [query, setQuery] = useState(initial);
  const [capInput,setCapInput] = useState("");
  const [result, setResult] = useState<Decision | null>(null);
  const [pending, setPending] = useState(false);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [task, setTask] = useState<TaskResult | null>(null);
  const preferences = useDadiPreferences();
  const section = useRef<HTMLElement>(null);
  const { listening, message, listen, stop } = useDictation(value => setQuery(value.slice(0,500)), speechLocale(preferences.language));
  function choosePrompt(prompt:string) {
    // Update the controlled input before requesting its native form submit.
    // This keeps the normal validation, request limits and pending/error handling.
    flushSync(()=>{stop();setQuery(prompt);setResult(null);setTask(null);});
    section.current?.querySelector<HTMLFormElement>("form.intent-form")?.requestSubmit();
  }
  return <section ref={section} className="meal-intent" aria-labelledby="intent-title">
    <div className="intent-hero">
      <div className="intent-content">
        <h2 id="intent-title">What are you craving today?</h2>
        <p>We’ll match your craving to your pantry, time and budget.</p>
        <AsyncForm className="intent-form" action={async form => {
          stop();
          const request = {
            message: query, cap: paise(form.get("cap")), minutes: Number(form.get("minutes")) || undefined,
            mood: form.get("mood") || undefined, hunger: form.get("hunger") || undefined,
            diet: form.get("diet") || undefined, mode: form.get("mode") || "either",
            preference: form.get("preference") || undefined,
          };
          setPending(true); setTask(null); setResult(null);
          dadiCue("", "thinking", false);
          try {
            if (taskRequest.test(query.trim())) {
              const reply = await api<TaskResult>("assistant", "POST", {message:query});
              setTask(reply);
              dadiCue(reply.message, reply.actions.length ? "point_right" : "approve");
              return;
            }
            const decision = await api<Decision>("food/decide", "POST", request);
            setResult(decision); setExpanded({});
            const meal = decision.choices[0];
            const option = meal?.recommended;
            dadiCue(decision.question || (option?.checkout === 0 && option.confidence === "pantry" ?
              "You have what you need for " + meal.meal.name + ". You can cook it without spending more." :
              meal ? "Take a look at " + meal.meal.name + " and the other options below." :
              "Try a broader request or give yourself a little more time."), decision.question || !meal ? "concern" : "approve");
          } catch (error) {
            dadiCue("I couldn’t finish that lookup. Try once more.", "concern", false);
            throw error;
          } finally { setPending(false); }
        }}>{busy => <>
          <div className="intent-input">
            <label><span className="sr-only">What are you craving today?</span><input name="craving" value={query} onChange={event => {stop();setQuery(event.target.value);}}
              placeholder="I have ₹120 and 20 minutes…" maxLength={500} required /></label>
            {preferences.voice && <button type="button" className={`button secondary intent-mic ${listening ? styles.recording : ""}`} disabled={busy} onClick={() => {listen();dadiCue("", listening ? "idle" : "listening", false);}} aria-pressed={listening} aria-label={listening ? "Stop listening" : "Use microphone"}>{listening ? <Square size={17} fill="currentColor" /> : <Mic size={19} />}</button>}
            <button className="button sunny" disabled={busy || !query.trim()}><Sparkles size={17} /> {busy ? "Checking…" : "Find meals"}</button>
          </div>
          {message && <p role="status" className="intent-voice">{message}</p>}
          <div className="intent-suggestions">
            {[["Quick and easy", "Something quick and easy"], ["Use my pantry", "What can I cook without spending anything?"], ["High-protein meals", "Suggest a high protein meal"]].map(([label, prompt]) =>
              <button type="button" key={label} disabled={busy} onClick={() => choosePrompt(prompt)}>{label}</button>)}
          </div>
          {result?.question && <label className="intent-ask">{result.question}<input name="cap" inputMode="decimal" type="number"
            min={0} max={100000} step=".01" placeholder="₹" value={capInput} onChange={event=>setCapInput(event.target.value)} required /></label>}
          <details className="intent-tune">
            <summary><SlidersHorizontal size={15} /> Adjust preferences</summary>
            <div className={styles.settings}>
              <div className={styles.limits}>
                {!result?.question && <label><span><Wallet size={15} /> Meal cap (₹)</span><input name="cap" type="number" min={0} max={100000} step=".01" inputMode="decimal" placeholder="Today's allowance" value={capInput} onChange={event=>setCapInput(event.target.value)} /></label>}
                <label><span><Clock size={15} /> Minutes available</span><input name="minutes" type="number" min={1} max={180} inputMode="numeric" placeholder="Usual time" /></label>
              </div>
              <ChoiceGroup name="mode" title="How to get it" initial="either" options={[
                {value:"either",label:"Compare",icon:GitCompareArrows},{value:"cook",label:"Cook",icon:ChefHat},{value:"order",label:"Order / pick up",icon:ShoppingBag}
              ]} />
              <ChoiceGroup name="preference" title="Prioritize" options={[
                {value:"",label:"My preference",icon:CircleCheck},{value:"balanced",label:"Balanced",icon:Scale},{value:"low-cost",label:"Low cost",icon:Wallet},{value:"convenience",label:"Convenience",icon:Zap}
              ]} />
              <ChoiceGroup name="diet" title="Diet" options={[
                {value:"",label:"My profile",icon:CircleCheck}, ...Object.entries(diets).map(([value,label])=>({value,label,icon:value==="omnivore"? Beef : value==="eggetarian"? Egg: Leaf}))
              ]} />
              <ChoiceGroup name="hunger" title="Hunger" options={[
                {value:"",label:"From request",icon:CircleCheck},{value:"light",label:"Light",icon:Coffee},{value:"hungry",label:"Hungry",icon:Utensils},{value:"very hungry",label:"Very hungry",icon:Flame}
              ]} />
              <ChoiceGroup name="mood" title="Mood" options={[
                {value:"",label:"From request",icon:CircleCheck},{value:"steady",label:"Okay",icon:Smile},{value:"tired",label:"Tired",icon:BatteryLow},{value:"stressed",label:"Stressed",icon:Coffee},{value:"energized",label:"Energized",icon:Zap}
              ]} />
            </div>
          </details>
        </>}</AsyncForm>
      </div>
      <div className="intent-photo"><Image src="/food/thali.webp" alt="" fill priority sizes="(max-width: 760px) 0px, 380px" /></div>
    </div>
    <div className="intent-results" aria-live="polite">
      {pending && <FoodSkeleton label="Checking meal options" />}
      {!pending && task && <section className="surface task-result">
        <h2>For this request</h2><p>{task.message}</p>
        {!!task.result?.meals.length && <MealList meals={task.result.meals} onMeal={onMeal} />}
        <div className="form-actions">{task.actions.map(action => action.type === "expense" ?
          <button className="button secondary" key={action.label} onClick={() => onExpense(action.amount)}>{action.label} <ArrowRight size={16} /></button> :
          navPaths.has(action.path) && <Link className="button secondary" key={action.label} href={{pathname:action.path,query:action.query}}>{action.label} <ArrowRight size={16} /></Link>)}</div>
      </section>}
      {!pending && result && !result.question && <section className="intent-matches">
        <div className="section-heading"><h2>Meals for this request</h2><span className="chip">{result.cap != null && `Up to ${cash(result.cap)} · `}{result.minutes} min</span></div>
        {result.requested_cap != null && result.daily_cap != null && result.cap != null &&
          result.requested_cap > result.cap && !result.pantry_only && <p className="result-notice">
          You requested {cash(result.requested_cap)}. Your food budget has {cash(result.daily_cap)} available today,
          so this search uses {cash(result.cap)}. <Link href="/budget" className="text-button">View budget limits</Link>
        </p>}
        {result.notice && <p className="result-notice">{result.notice}</p>}
        {result.pantry_only && result.choices.length<3 && <div className="form-actions">
          <Link className="button secondary" href="/pantry">Update pantry <ArrowRight size={16} /></Link>
          <button className="button secondary" type="button" onClick={()=>choosePrompt("Something quick and easy")}>Try quick meals instead <ArrowRight size={16} /></button>
        </div>}
        {result.choices.some(choice => choice.reason) && <p className="muted">
          {result.explanation_source && result.explanation_source !== "template"
            ? "AI-assisted ranking & explanations · verified constraints and clearly marked estimates"
            : "Rule-based ranking & explanations · verified constraints and clearly marked estimates"}
        </p>}
        {!!result.choices.length && <div className="catalog-grid">{result.choices.map(choice => {
          const home = choice.comparison.options[0];
          const picked = choice.recommended;
          const ready = choice.comparison.options.filter(option => option.channel === "delivery" || option.channel === "nearby");
          return <RecipeCard meal={choice.meal} key={choice.meal.id}
            onOpen={() => onMeal({ ...choice.meal, comparison: choice.comparison })}>
            <div className="intent-card-detail">
              <strong>{picked ? picked.name : choice.conditional ? "Cook if you can get the ingredients in time" : "Review what's available"}</strong>
              {picked?.checkout != null ? <p>{cash(picked.checkout)} checkout · {picked.minutes} min</p> :
                choice.conditional ? <p>{cash(home.checkout!)} ingredient estimate · {home.prep} min prep</p> :
                <p>Price, availability or suitability needs confirmation.</p>}
              {choice.reason && <p>{choice.reason}</p>}
              <p className="muted">{ready.some(option => option.feasible) ? "Prepared option available" : "No verified prepared checkout for this request"}</p>
              <details className="embedded-comparison" onToggle={event => {
                const open = event.currentTarget.open;
                setExpanded(previous => ({ ...previous, [choice.meal.id]: open }));
              }}>
                <summary><GitCompareArrows size={16} /> Compare cooking and ordering</summary>
                {expanded[choice.meal.id] && <CompareResult result={choice.comparison} compact />}
              </details>
            </div>
          </RecipeCard>;
        })}</div>}
        {!result.choices.length && <Link className="text-button" href={"/recipes?q=" + encodeURIComponent(query)}>Explore recipes <ArrowRight size={16} /></Link>}
      </section>}
    </div>
  </section>;
}

function ChoiceGroup({name,title,initial="",options}:{name:string;title:string;initial?:string;options:{value:string;label:string;icon:LucideIcon}[]}) {
  return <fieldset className={styles.choices}>
    <legend>{title}</legend>
    <div>{options.map(({value,label,icon:Icon})=><label className={styles.choice} key={value}>
      <input type="radio" name={name} value={value} defaultChecked={value===initial} />
      <span><Icon size={15} aria-hidden />{label}</span>
    </label>)}</div>
  </fieldset>;
}

export function EmbeddedComparison({ meal, servings, expanded = false, onLeave }: {
  meal: Meal; servings: number; expanded?: boolean; onLeave?: () => void;
}) {
  const [result, setResult] = useState<Comparison | null>(meal.comparison ?? null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function load() {
    if (busy || result?.servings === servings) return;
    setBusy(true); setError("");
    try {
      const context = meal.comparison;
      const comparison = await api<Comparison>("food/compare", "POST", {
        recipe_id: meal.id, servings, cap: context?.cap, minutes: context?.minutes,
        context: meal.comparison?.request_context, preference: meal.comparison?.preference,
      });
      setResult(comparison);
    } catch (failure) { setError(failure instanceof Error ? failure.message : "Could not compare acquisition options."); }
    finally { setBusy(false); }
  }
  return <details className="embedded-comparison recipe-comparison" open={expanded || undefined} onToggle={event => {
    if (event.currentTarget.open) void load();
  }}>
    <summary><GitCompareArrows size={17} /> Compare cooking and ordering</summary>
    {busy && <p role="status">Checking pantry and checkout…</p>}
    {error && <Alert>{error}</Alert>}
    {result?.servings === servings && <CompareResult result={result} compact />}
    {result?.servings !== servings && !busy && <button className="button secondary" onClick={() => void load()}>
      {error ? "Try again" : "Refresh for " + servings + " serving" + (servings === 1 ? "" : "s")}</button>}
    {result?.ingredients.some(part => part.missing > 0) && <div className="form-actions">{result.ingredients.filter(part => part.missing > 0).slice(0, 4).map(part =>
      <Link key={part.id} className="text-button" onClick={onLeave} href={"/recipes?view=products&q=" + encodeURIComponent(part.name.split(" (")[0])}>
        Check {part.name} packs <ArrowRight size={14} /></Link>)}</div>}
    <Link className="text-button" onClick={onLeave} href={`/compare?mode=meal&recipe=${meal.id}&servings=${servings}`}>Add a shop or prepared-meal quote <ArrowRight size={15} /></Link>
  </details>;
}
