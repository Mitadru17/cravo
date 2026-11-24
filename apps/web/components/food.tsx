"use client";

import { ArrowRight, Clock3, CookingPot, Flame, Leaf, Search, Sparkles, ThumbsDown, ThumbsUp, Utensils, Wallet, Zap } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import Image from "next/image";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Alert, AsyncForm, Blank, MealImage, MealList, Modal } from "./common";
import { CookingSteps, ExternalDiscovery, RecipeVideos, SaveRecipe, SavedRecipes } from "./recipe-tools";
import { api, cash, dateLabel, diets, paise, tools, values, type Meal, type Profile, type Result } from "./data";

export function CheckIn({ profile, onResult, onMeal }: {
  profile: Profile; onResult: (result: Result) => void; onMeal: (meal: Meal) => void;
}) {
  const [result, setResult] = useState<Result | null>(null);
  return <>
    <section className="surface check-panel">
      <AsyncForm action={async form => {
        const response = await api<Result>("checkins", "POST", {
          cap: paise(form.get("cap")), minutes: Number(form.get("minutes")), mood: form.get("mood"),
          hunger: form.get("hunger"), equipment: form.getAll("tools"), pantry: values(form.get("pantry")),
          diet: form.get("diet") || null,
        });
        setResult(response); onResult(response);
      }}>{busy => <>
        <div className="check-grid">
          <fieldset><legend>How hungry are you?</legend><div className="chips">{[
            ["light", "A little"], ["hungry", "Hungry"], ["very hungry", "Very hungry"],
          ].map(([value, label]) => <label className="check-chip" key={value}>
            <input type="radio" name="hunger" value={value} defaultChecked={value === "hungry"} />{label}</label>)}</div></fieldset>
          <fieldset><legend>How are you feeling?</legend><div className="chips">{[
            ["steady", "Okay"], ["tired", "Tired"], ["stressed", "Stressed"], ["energized", "Energized"],
          ].map(([value, label]) => <label className="check-chip" key={value}>
            <input type="radio" name="mood" value={value} defaultChecked={value === "steady"} />{label}</label>)}</div></fieldset>
        </div>
        <div className="fields"><label>Time available (minutes)<input name="minutes" type="number" required min={1} max={180} defaultValue={profile.minutes} /></label>
          <label>Meal cap (₹) <small>Optional, up to today’s allowance</small>
            <input name="cap" type="number" min="0" max="100000" step=".01" inputMode="decimal" placeholder="Use my allowance" /></label></div>
        <fieldset><legend>Tools available now</legend>
          <div className="chips">{profile.equipment.map(tool => <label className="check-chip" key={tool}>
            <input name="tools" type="checkbox" value={tool} defaultChecked /><CookingPot size={15} />{tools[tool]}</label>)}</div>
          <small className="muted">{profile.equipment.length ? "Uncheck all for no-cook meals." : "No cooking tools selected in your profile."}</small>
        </fieldset>
        <div className="fields"><label>Ingredients on hand <small>Separate with commas</small>
          <input name="pantry" placeholder="Cooked rice, cucumber…" maxLength={500} /></label>
          <label>Today’s diet<select name="diet" defaultValue="">
            <option value="">Use profile diet</option>{Object.entries(diets).filter(([id]) => id !== "omnivore").map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select></label></div>
        <button className="button primary" disabled={busy}><Sparkles size={17} />{busy ? "Checking available meals…" : "Find my meals"}<ArrowRight size={17} /></button>
      </>}</AsyncForm>
    </section>
    <div aria-live="polite" aria-atomic="false">{result && <Recommendations result={result} onMeal={onMeal} />}</div>
  </>;
}

export function Recommendations({ result, onMeal }: { result: Result; onMeal: (meal: Meal) => void }) {
  const reduced = useReducedMotion();
  return <section className="results">
    <div className="section-heading"><h2>Your meal matches</h2>
      {result.cap !== null && <span className="chip">Up to {cash(result.cap)}</span>}</div>
    {result.notice && <p className="result-notice">{result.notice}</p>}
    {result.meals.length > 0 && <div className="reco-grid">
      {result.meals.map((meal, index) => {
        const Glyph = meal.category === "Super-budget" ? Wallet : meal.category === "Balanced" ? Leaf : Zap;
        return <motion.article key={meal.id} className="recommend-card"
          initial={reduced ? false : { opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }}
          transition={{ duration: .18, delay: reduced ? 0 : index * .04, ease: [.23, 1, .32, 1] }}>
          <div className="recommend-meta"><span><Glyph size={16} />{meal.category}</span><strong>{meal.cost === null ? "—" : cash(meal.cost)}</strong></div>
          <MealImage meal={meal} /><h3>{meal.name}</h3>
          <div className="meal-facts"><span><Clock3 size={15} />{meal.minutes} min</span><span><Flame size={15} />{Math.round(meal.nutrition.calories)} kcal</span></div>
          <p>{meal.reason}</p>
          <button className="text-button" onClick={() => onMeal(meal)}>View recipe <ArrowRight size={16} /></button>
        </motion.article>;
      })}
    </div>}
    {!result.meals.length && <Blank title="No matching meals">Try changing when or how you can cook, or check the food budget for today.</Blank>}
    {result.unavailable.length > 0 && <p className="muted">Unavailable categories: {result.unavailable.join(", ")}.</p>}
    {Object.keys(result.rejected).length > 0 && <details className="diagnostics">
      <summary>Why some recipes were filtered</summary>
      <ul>{Object.entries(result.rejected).map(([key, count]) => <li key={key}>{key} · {count}</li>)}</ul>
    </details>}
  </section>;
}

export function Explorer({ onMeal }: { onMeal: (meal: Meal) => void }) {
  const initial = useSearchParams();
  return <RecipeExplorer key={initial.toString()} onMeal={onMeal} direct={initial.get("recipe")} initialQuery={initial.get("q") ?? ""} />;
}

function RecipeExplorer({ onMeal, direct, initialQuery }: {
  onMeal: (meal: Meal) => void; direct: string | null; initialQuery: string;
}) {
  const [query, setQuery] = useState(initialQuery);
  const [mode, setMode] = useState("catalog");
  const [maxPrice, setMaxPrice] = useState("");
  const [maxTime, setMaxTime] = useState("");
  const opened = useRef("");
  useEffect(() => {
    if (!direct || opened.current === direct) return;
    const abort = new AbortController();
    api<Meal[]>("recipes","GET",undefined,abort.signal).then(meals=>{
      if (abort.signal.aborted) return;
      opened.current = direct;
      const meal = meals.find(item=>item.id===direct);
      if(meal) onMeal(meal);
    }).catch(()=>{});
    return ()=>abort.abort();
  }, [direct,onMeal]);
  const [diet, setDiet] = useState("");
  const [tool, setTool] = useState("");
  const [catalog, setCatalog] = useState<Meal[] | null>(null);
  const [failure, setFailure] = useState("");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const abort = new AbortController();
    const params = new URLSearchParams();
    if (query) params.set("q", query);
    if (diet) params.set("diet", diet);
    if (tool) params.set("equipment", tool);
    const timer = setTimeout(() => {
      api<Meal[]>("recipes?" + params, "GET", undefined, abort.signal).then(result => {
        setCatalog(result); setFailure("");
      }).catch(error => { if (!abort.signal.aborted) setFailure(error.message); });
    }, 160);
    return () => { clearTimeout(timer); abort.abort(); };
  }, [query, diet, tool, attempt]);
  const visible = catalog?.filter(meal=>(!maxPrice || meal.cost !== null && meal.pricing === "estimated" && meal.cost <= Number(maxPrice)*100) &&
    (!maxTime || meal.minutes <= Number(maxTime)));
  async function openCatalog(id:string) {
    const rows=await api<Meal[]>("recipes");
    const recipe=rows.find(row=>row.id===id);
    if(!recipe) throw new Error("Recipe not found.");
    onMeal(recipe);
  }
  return <>
    <section className="explorer-top">
      <div><h2>Ideas for your kitchen</h2><p>Browse Indian meals for a stove, kettle or no cooking at all.</p></div>
      <Image src="/food/lemon-chana-chaat.webp" alt="" width={370} height={190} sizes="(max-width: 700px) 0px, 370px" />
    </section>
    <section className="surface explorer">
      <div className="segmented" aria-label="Recipe sources">{[["catalog","Cravo catalog"],["external","External discovery"],["saved","Saved"]].map(([id,label]) =>
        <button type="button" key={id} onClick={()=>setMode(id)} aria-pressed={mode===id}>{label}</button>)}</div>
      {mode==="external" ? <ExternalDiscovery initial={query} /> :
        mode==="saved" ? <SavedRecipes onCatalog={openCatalog} /> : <>
      <div className="search-bar">
        <label className="search"><Search size={20} /><span className="sr-only">Search recipes</span>
          <input type="search" value={query} maxLength={80} onChange={event => setQuery(event.target.value)} placeholder="Search meals or ingredients" /></label>
        <label><span className="sr-only">Filter by diet</span><select value={diet} onChange={event => setDiet(event.target.value)}>
          <option value="">All diets</option>{Object.entries(diets).filter(([id]) => id !== "omnivore").map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </select></label>
        <label><span className="sr-only">Filter by equipment</span><select value={tool} onChange={event => setTool(event.target.value)}>
          <option value="">All tools</option><option value="none">No cook</option>{Object.entries(tools).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </select></label>
      </div>
      <details className="catalog-filters"><summary>Price and time filters</summary><div className="fields">
        <label>Max cost per serving (₹)<input type="number" min={0} value={maxPrice} onChange={event=>setMaxPrice(event.target.value)} /></label>
        <label>Max preparation time (min)<input type="number" min={1} value={maxTime} onChange={event=>setMaxTime(event.target.value)} /></label></div></details>
      {failure ? <><Alert>{failure}</Alert><button className="button secondary" onClick={() => setAttempt(attempt + 1)}>Try again</button></> :
        !visible ? <p role="status">Loading recipes…</p> : !visible.length ? <Blank title="No recipes found">Try a different ingredient or remove a filter.</Blank> :
        <><p className="muted" aria-live="polite">{visible.length} {visible.length === 1 ? "recipe" : "recipes"} · City cost estimates</p><MealList meals={visible} onMeal={onMeal} /></>}</>}
    </section>
  </>;
}

export function RecipeDetail({ meal, onClose, onSaved, onOpen }: {
  meal: Meal; onClose: () => void; onSaved: () => void; onOpen: (id: string) => Promise<void>;
}) {
  const [logging, setLogging] = useState(false);
  const [servings, setServings] = useState(1);
  const [cooking, setCooking] = useState(false);
  const portion = (value:number) => Math.round(value*servings*10)/10;
  const [spend, setSpend] = useState(false);
  const [rating, setRating] = useState(0);
  const [feedbackError, setFeedbackError] = useState("");
  const [quote, setQuote] = useState<{ source: string; amount: number } | null>(null);
  const requestKey = useRef("");
  async function rate(score: number) {
    try {
      await api("recipes/" + meal.id + "/feedback", "PUT", { rating: score });
      setRating(score); setFeedbackError("");
    } catch (error) {
      setFeedbackError(error instanceof Error ? error.message : "Could not save your rating.");
    }
  }
  return <Modal title={meal.name} onClose={onClose} wide>
    <div className="recipe-intro">
      {meal.image && <MealImage meal={meal} />}
      <div><p>{meal.description}</p>
        <div className="meal-facts"><span><Clock3 size={16} /> {meal.minutes} min</span>
          <span><Utensils size={16} /> {servings} serving{servings === 1 ? "" : "s"}</span><span><Leaf size={16} /> {diets[meal.diet]}</span></div>
        <p className="muted">{meal.equipment.length ? meal.equipment.map(key => tools[key]).join(", ") : "No cooking equipment"} · {meal.serving_grams} g ingredients per serving</p>
        {meal.reason && <p>{meal.reason}</p>}
      </div>
    </div>
    <div className="recipe-toolbar">
      <label>Servings<select value={servings} onChange={event=>setServings(Number(event.target.value))}>
        {Array.from({length:10},(_,index)=><option key={index} value={index+1}>{index+1}</option>)}</select></label>
      <SaveRecipe recipe={meal.id} />
      <Link href={`/compare?recipe=${meal.id}&servings=${servings}`} className="button secondary" onClick={onClose}>Compare checkout <ArrowRight size={16} /></Link>
      <Link href={"/plan?recipe="+meal.id} className="text-button" onClick={onClose}>Add to plan</Link>
    </div>
    <div className="recipe-stats">
      <div><small>Est. ingredient cost</small><strong>{meal.cost === null ? "Unavailable" : cash(meal.cost*servings)}</strong></div>
      <div><small>Energy</small><strong>{portion(meal.nutrition.calories)} kcal</strong></div>
      <div><small>Protein</small><strong>{portion(meal.nutrition.protein)} g</strong></div>
      <div><small>Fibre</small><strong>{portion(meal.nutrition.fibre)} g</strong></div>
    </div>
    {meal.projected_balance != null && servings === 1 && <p className="muted">Estimated balance after this meal: {cash(meal.projected_balance)}.</p>}
    {meal.pricing !== "estimated" && <Alert>{meal.pricing === "stale" ? "This price estimate is out of date." : "Some ingredient prices are missing."}</Alert>}
    <p className="muted">Also estimated: {meal.nutrition.carbs} g carbs and {meal.nutrition.fat} g fat per serving. USDA FoodData Central inputs.</p>
    <h3>Ingredients and estimated cost</h3>
    <ul className="ingredient-list">{meal.ingredients.map(part => <li key={part.id}>
      <span className="ingredient-check"><label><input type="checkbox" /> {part.name} <small>{portion(part.grams)} g</small></label>{part.source && <small className="price-source">{part.source} · {part.observed_on && dateLabel(part.observed_on, { day: "numeric", month: "short", year: "numeric" })}</small>}</span>
      <strong>{part.cost === null ? "—" : cash(part.cost*servings)}</strong>
    </li>)}</ul>
    <p className="muted">{meal.allergens.length ? "Listed allergens: " + meal.allergens.join(", ") + ". " : ""}
      Check ingredient labels and preparation surfaces for cross-contact.</p>
    <details className="quote-detail">
      <summary>Compare with a local price</summary>
      <p className="muted">Enter a price you found for one comparable serving, including any fees.</p>
      <AsyncForm action={async form => {
        const amount = paise(form.get("quote"));
        if (amount === null || amount <= 0) throw new Error("Enter the price you found.");
        setQuote({ source: String(form.get("source")), amount });
      }}>{busy => <>
        <div className="fields">
          <label>Price source<select name="source">
            <option>Canteen or mess</option><option>Kirana</option><option>Delivery</option><option>Quick commerce</option>
          </select></label>
          <label>Price you found (₹)<input name="quote" type="number" min=".01" max="100000" step=".01" required /></label>
        </div>
        <button className="button secondary" disabled={busy}>Compare prices</button>
      </>}</AsyncForm>
      {quote && <p className="quote-result" role="status"><strong>{quote.source}: {cash(quote.amount)}</strong> · Your quote.
        {meal.cost !== null && meal.pricing === "estimated"
          ? ` Home cooking estimate: ${cash(meal.cost)}. ${meal.cost === quote.amount ? "Same cost." :
            `Difference: ${cash(Math.abs(meal.cost - quote.amount))}.`}`
          : " A current home-cooking estimate is unavailable."}</p>}
    </details>
    <h3>How to make it</h3>
    {cooking ? <CookingSteps steps={meal.instructions} onDone={()=>{setCooking(false);setLogging(true);}} /> :
      <><ol className="steps-list">{meal.instructions.map(step => <li key={step}>{step}</li>)}</ol>
        {!!meal.instructions.length && <button type="button" className="button secondary" onClick={()=>setCooking(true)}><CookingPot size={17} />Start cooking mode</button>}</>}
    <RecipeVideos id={meal.id} name={meal.name} />
    {meal.substitution && <button className="text-button" onClick={() => void onOpen(meal.substitution!.id).catch(error => setFeedbackError(error.message))}>
      Try {meal.substitution.name} instead · {cash(meal.substitution.cost)} <ArrowRight size={16} /></button>}
    <div className="recipe-actions">
      <div className="feedback">
        <button className="icon-button" aria-label="Show me more like this" aria-pressed={rating === 5} onClick={() => void rate(5)}><ThumbsUp size={18} /></button>
        <button className="icon-button" aria-label="Show me fewer like this" aria-pressed={rating === 1} onClick={() => void rate(1)}><ThumbsDown size={18} /></button>
        {rating > 0 && <span role="status">Feedback saved</span>}
      </div>
      {!logging && <button className="button primary" onClick={() => setLogging(true)}>Log this meal <ArrowRight size={17} /></button>}
    </div>
    {feedbackError && <Alert>{feedbackError}</Alert>}
    {logging && <AsyncForm className="log-form" action={async form => {
      requestKey.current ||= crypto.randomUUID();
      await api("logs", "POST", { recipe_id: meal.id, servings: Number(form.get("servings")),
        expense: spend ? paise(form.get("expense")) : null, request_key: requestKey.current, use_pantry:form.has("usePantry") });
      onSaved();
    }}>{busy => <>
      <label>Servings eaten<input name="servings" type="number" min={1} max={10} defaultValue={servings} required /></label>
      <label className="toggle-row"><input type="checkbox" name="usePantry" /> Deduct ingredients used from my pantry</label>
      <label className="toggle-row"><input type="checkbox" checked={spend} onChange={event => setSpend(event.target.checked)} /> Also record actual spending</label>
      {spend && <label>Actual amount spent (₹)<input name="expense" type="number" inputMode="decimal" min=".01"
        max="100000" step=".01" required /></label>}
      <button className="button primary" disabled={busy}>{busy ? "Saving…" : spend ? "Confirm meal and expense" : "Confirm meal log"}</button>
    </>}</AsyncForm>}
  </Modal>;
}
