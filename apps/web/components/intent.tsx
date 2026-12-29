"use client";

import { ArrowRight, GitCompareArrows, Mic, SlidersHorizontal, Sparkles } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { Alert, AsyncForm, MealList } from "./common";
import { CompareResult, type Comparison } from "./comparison";
import { api, cash, diets, paise, type Meal } from "./data";
import { FoodSkeleton, RecipeCard } from "./discover";
import { dadiCue, speechLocale, useDadiPreferences } from "./dadi-settings";
import { navPaths, type Action } from "./phase3-data";
import { useDictation } from "./voice";

type TaskResult = {message:string; actions:Action[]; result?:{meals:Meal[]}};
const taskRequest = /^(?:(?:please )?(?:log|record|add|open|show|scan|set|edit|update|clear|delete)\b|how much (?:did i spend|have i spent|is left)\b|how many (?:calories|kcal)\b)/i;

type Decision = {
  choices: { meal: Meal; comparison: Comparison; recommended: Comparison["options"][number] | null; conditional: boolean; reason?: string }[];
  cap: number | null; minutes: number; question: string | null; notice: string | null;
  explanation_source?: "template" | "gemini" | "ollama" | "openrouter";
};

export function MealIntent({ onMeal, onExpense }: { onMeal: (meal: Meal) => void; onExpense: (amount:number|null) => void }) {
  const incoming = useSearchParams().get("q") ?? "";
  return <MealIntentForm key={incoming} initial={incoming} onMeal={onMeal} onExpense={onExpense} />;
}

function MealIntentForm({ onMeal, onExpense, initial }: { onMeal: (meal: Meal) => void; onExpense: (amount:number|null) => void; initial: string }) {
  const [query, setQuery] = useState(initial);
  const [result, setResult] = useState<Decision | null>(null);
  const [pending, setPending] = useState(false);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [task, setTask] = useState<TaskResult | null>(null);
  const preferences = useDadiPreferences();
  const { listening, message, listen } = useDictation(setQuery, speechLocale(preferences.language));
  return <section className="meal-intent" aria-labelledby="intent-title">
    <div className="intent-hero">
      <div className="intent-content">
        <h2 id="intent-title">What are you craving today?</h2>
        <p>Tell Cravo what sounds good. We’ll check your pantry, time and food budget.</p>
        <AsyncForm className="intent-form" action={async form => {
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
            <label><span className="sr-only">What are you craving today?</span><input name="craving" value={query} onChange={event => setQuery(event.target.value)}
              placeholder="I have ₹120 and 20 minutes…" maxLength={500} required /></label>
            {preferences.voice && <button type="button" className="button secondary intent-mic" onClick={() => {listen();dadiCue("", listening ? "idle" : "listening", false);}} aria-label={listening ? "Stop listening" : "Use microphone"}><Mic size={19} /></button>}
            <button className="button sunny" disabled={busy || !query.trim()}><Sparkles size={17} /> {busy ? "Checking…" : "Find meals"}</button>
          </div>
          {message && <p role="status" className="intent-voice">{message}</p>}
          <div className="intent-suggestions">
            {[["Quick and easy", "Something quick and easy"], ["Use my pantry", "What can I cook without spending anything?"], ["Banana kettle oats", "Banana kettle oats"]].map(([label, prompt]) =>
              <button type="button" key={label} onClick={() => setQuery(prompt)}>{label}</button>)}
          </div>
          {result?.question && <label className="intent-ask">{result.question}<input name="cap" inputMode="decimal" type="number"
            min={0} max={100000} step=".01" placeholder="₹" required /></label>}
          <details className="intent-tune">
            <summary><SlidersHorizontal size={15} /> Adjust preferences</summary>
            <div className="fields">
              {!result?.question && <label>Meal cap (₹)<input name="cap" type="number" min={0} max={100000} step=".01" inputMode="decimal" placeholder="Use today's allowance" /></label>}
              <label>Minutes available<input name="minutes" type="number" min={1} max={180} placeholder="Use my usual time" /></label>
              <label>Mood<select name="mood"><option value="">Use request</option><option value="steady">Okay</option><option value="tired">Tired</option><option value="stressed">Stressed</option><option value="energized">Energized</option></select></label>
              <label>Hunger<select name="hunger"><option value="">Use request</option><option value="light">A little</option><option value="hungry">Hungry</option><option value="very hungry">Very hungry</option></select></label>
              <label>Diet<select name="diet"><option value="">Use my profile</option>{Object.entries(diets).filter(([id]) => id !== "omnivore").map(([id, name]) =>
                <option key={id} value={id}>{name}</option>)}</select></label>
              <label>How to get it<select name="mode"><option value="either">Compare options</option><option value="cook">Prefer to cook</option><option value="order">Prefer to order or pick up</option></select></label>
              <label>Prioritize<select name="preference"><option value="">Use my preference</option><option value="balanced">Cost and time</option><option value="low-cost">Lower checkout</option><option value="convenience">Convenience</option></select></label>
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
        {result.notice && <p className="result-notice">{result.notice}</p>}
        {result.choices.some(choice => choice.reason) && <p className="muted">
          {result.explanation_source && result.explanation_source !== "template"
            ? "AI-assisted explanations · meal choices and prices checked against available data"
            : "Rule-based explanations · meal choices and prices checked against available data"}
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
