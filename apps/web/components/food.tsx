"use client";

import { dadiCue } from "./dadi-settings";
import { ArrowRight, Clock3, CookingPot, Flame, Leaf, Minus, Plus, Sparkles, ThumbsDown, ThumbsUp, Utensils, Wallet, Zap } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Alert, AsyncForm, Blank, MealImage, Modal, PhotoCredit } from "./common";
import { CookingSteps, RecipeVideos, SaveRecipe } from "./recipe-tools";
import { RecipeIngredientCard } from "./discover";
import { EmbeddedComparison } from "./intent";
import { DishSteps, DishValue, FoodPriceLink, type DishStep } from "./dish-detail";
import { VisualSearch } from "./visual-search";
import styles from "./food-experience.module.css";
import { api, cash, diets, paise, tools, values, type Meal, type Profile, type Result } from "./data";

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
            <option value="">Use profile diet</option>{Object.entries(diets).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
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
          <div className="meal-facts"><span><Clock3 size={15} />{meal.minutes} min</span>{meal.nutrition_complete !== false && <span><Flame size={15} />{Math.round(meal.nutrition.calories)} kcal</span>}</div>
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

export function RecipeDetail({ meal, identity, onClose, onSaved, onOpen }: {
  meal: Meal; identity: string; onClose: () => void; onSaved: (usedPantry:boolean) => void; onOpen: (id: string) => Promise<void>;
}) {
  const [logging, setLogging] = useState(false);
  const [step,setStep] = useState<DishStep>(meal.openCooking || meal.openMedia ? "method" : "overview");
  const router = useRouter();
  const [servings, setServings] = useState(1);
  const [cooking, setCooking] = useState(Boolean(meal.openCooking && meal.instructions.length));
  const portion = (value:number) => Math.round(value*servings*10)/10;
  const [spend, setSpend] = useState(false);
  const [logServings, setLogServings] = useState(servings);
  const [enteredExpense, setEnteredExpense] = useState<string | null>(null);
  const [confirmedExpense, setConfirmedExpense] = useState(false);
  const [stockParts, setStockParts] = useState<Meal["ingredients"] | null>(null);
  const hasStock = meal.ingredients.every(part => part.pantry !== undefined);
  useEffect(() => {
    if (hasStock || stockParts || step !== "ingredients") return;
    const controller = new AbortController();
    api<Meal>("food/catalogue/" + encodeURIComponent(meal.id), "GET", undefined, controller.signal)
      .then(value => setStockParts(value.ingredients)).catch(() => {});
    return () => controller.abort();
  }, [meal.id, hasStock, stockParts, step]);
  const stockIngredients = hasStock ? meal.ingredients : stockParts ?? meal.ingredients;
  const suggestedExpense = meal.cost != null && meal.pricing === "estimated" ? String(Math.round(meal.cost * logServings) / 100) : "";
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
  return <Modal title={meal.name} onClose={onClose} wide variant="dish-dialog">
    <DishSteps step={step} onStep={setStep} />
    {step === "overview" && <><div className={"recipe-intro " + styles.recipeHero}>
      <MealImage meal={meal} />
      <div className={styles.recipeSummary}><p>{meal.description}</p>
        <div className="meal-facts"><span><Clock3 size={16} /> {meal.minutes} min</span>
          <span><Utensils size={16} /> {servings} serving{servings === 1 ? "" : "s"}</span><span><Leaf size={16} /> {diets[meal.diet]}</span></div>
        <p className="muted">{meal.equipment.length ? meal.equipment.map(key => tools[key]).join(", ") : "No cooking equipment"} · {meal.serving_grams} g ingredients per serving</p>
        {meal.reason && <p>{meal.reason}</p>}
      </div>
    </div>
    <PhotoCredit credit={meal.image_credit} />
    <div className="dish-quick-actions">
      <FoodPriceLink name={meal.name} onLeave={onClose} />
      <button type="button" className="button secondary" onClick={() => setStep("ingredients")}>Browse ingredients <ArrowRight size={16} /></button>
      <button type="button" className="button secondary" onClick={() => setStep("value")}>Cook vs order <ArrowRight size={16} /></button>
    </div></>}
    <div className={"recipe-toolbar " + styles.servingToolbar}>
      <div className={styles.servingControl}>
        <button type="button" className={styles.servingButton} aria-label="Decrease servings" disabled={servings === 1} onClick={() => setServings(value => Math.max(1,value-1))}><Minus size={17} /></button>
        <label>Servings<select value={servings} onChange={event=>setServings(Number(event.target.value))}>
          {Array.from({length:10},(_,index)=><option key={index} value={index+1}>{index+1}</option>)}</select></label>
        <button type="button" className={styles.servingButton} aria-label="Increase servings" disabled={servings === 10} onClick={() => setServings(value => Math.min(10,value+1))}><Plus size={17} /></button>
      </div>
      <SaveRecipe recipe={meal.id} initial={meal.saved} />
      <Link href={"/plan?recipe="+meal.id} className="text-button" onClick={onClose}>Add to plan</Link>
    </div>
    {step === "overview" && <><div className={styles.nutritionPanel}>
      <div className={styles.shelfHeading}><h3>Meal at a glance</h3><span>Estimate for {servings} {servings === 1 ? "serving" : "servings"}</span></div>
      <div className={styles.recipeMetrics}>
        <div><Wallet size={20} aria-hidden /><small>Ingredient cost</small><strong>{meal.cost === null ? "Unavailable" : cash(meal.cost*servings)}</strong></div>
        {meal.nutrition_complete !== false && <>
          <div><Flame size={20} aria-hidden /><small>Calories</small><strong>{portion(meal.nutrition.calories)} <em>kcal</em></strong></div>
          <div><Utensils size={20} aria-hidden /><small>Protein</small><strong>{portion(meal.nutrition.protein)} <em>g</em></strong></div>
          <div><Leaf size={20} aria-hidden /><small>Fibre</small><strong>{portion(meal.nutrition.fibre)} <em>g</em></strong></div>
        </>}
      </div>
    </div>
    {meal.projected_balance != null && servings === 1 && <p className="muted">Estimated balance after this meal: {cash(meal.projected_balance)}.</p>}
    {meal.pricing !== "estimated" && <Alert>{meal.pricing === "stale" ? "This price estimate is out of date." : "Some ingredient prices are missing."}</Alert>}
    <p className="muted">{meal.nutrition_complete === false ? "Some ingredients lack composition data for a full nutrition estimate." : <>Also estimated: {meal.nutrition.carbs} g carbs and {meal.nutrition.fat} g fat per serving. USDA FoodData Central inputs.</>}</p>
    </>}
    {step === "ingredients" && <><h3>Ingredients and estimated cost</h3>
    <VisualSearch scope="ingredients" label="Find a recipe ingredient" choices={meal.ingredients}
      onPick={item => {onClose();router.push("/recipes?ingredient=" + encodeURIComponent(item.id));}} />
    {!hasStock && !stockParts && <p className="muted">Checking pantry availability. An unknown amount is not marked as missing.</p>}
    <div className="ingredient-tiles">{stockIngredients.map(part => <RecipeIngredientCard
      key={part.id} part={{ ...part, image: part.image ?? null, measure: null }} servings={servings}
      price={meal.pricing === "estimated" ? part.cost : null} observed={part.observed_on} onLeave={onClose} />)}</div>
    <p className="muted">{meal.allergens.length ? "Listed allergens: " + meal.allergens.join(", ") + ". " : ""}
      Check ingredient labels and preparation surfaces for cross-contact.</p>
    </>}
    {step === "value" && <><DishValue name={meal.name} onLeave={onClose} servings={servings}
      cookCost={meal.cost != null && meal.pricing === "estimated" ? meal.cost*servings : null}>
      <EmbeddedComparison meal={meal} servings={servings} expanded onLeave={onClose} />
    </DishValue>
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
    </>}
    {step === "method" && <><h3>How to make it</h3>
    {cooking ? <CookingSteps steps={meal.instructions} storageKey={identity + ":" + meal.id} onDone={()=>{setCooking(false);setLogging(true);}} /> :
      <><ol className="steps-list">{meal.instructions.map(step => <li key={step}>{step}</li>)}</ol>
        {!!meal.instructions.length && <button type="button" className="button secondary" onClick={()=>{setCooking(true);dadiCue(meal.instructions[0], "cooking_guide");}}><CookingPot size={17} />Start cooking mode</button>}</>}
    <RecipeVideos id={meal.id} name={meal.name} openInitially={meal.openMedia} /></>}
    {meal.substitution && <button className="text-button" onClick={() => void onOpen(meal.substitution!.id).catch(error => setFeedbackError(error.message))}>
      Try {meal.substitution.name} instead · {cash(meal.substitution.cost)} <ArrowRight size={16} /></button>}
    <div className="recipe-actions">
      <div className="feedback">
        <button className="icon-button" aria-label="Show me more like this" aria-pressed={rating === 5} onClick={() => void rate(5)}><ThumbsUp size={18} /></button>
        <button className="icon-button" aria-label="Show me fewer like this" aria-pressed={rating === 1} onClick={() => void rate(1)}><ThumbsDown size={18} /></button>
        {rating > 0 && <span role="status">Feedback saved</span>}
      </div>
      {!logging && <button className="button primary" onClick={() => {setLogServings(servings); setLogging(true);}}>Log this meal <ArrowRight size={17} /></button>}
    </div>
    {feedbackError && <Alert>{feedbackError}</Alert>}
    {logging && <AsyncForm className="log-form" action={async form => {
      if (spend && !confirmedExpense) throw new Error("Confirm the amount actually spent before saving.");
      requestKey.current ||= crypto.randomUUID();
      await api("logs", "POST", { recipe_id: meal.id, servings: Number(form.get("servings")),
        expense: spend ? paise(form.get("expense")) : null, request_key: requestKey.current, use_pantry:form.has("usePantry") });
      onSaved(form.has("usePantry"));
    }}>{busy => <>
      <label>Servings eaten<input name="servings" type="number" min={1} max={10} value={logServings} onChange={event => {setLogServings(Number(event.target.value));setConfirmedExpense(false);}} required /></label>
      <label className="toggle-row"><input type="checkbox" name="usePantry" /> Deduct ingredients used from my pantry</label>
      <label className="toggle-row"><input type="checkbox" checked={spend} onChange={event => {setSpend(event.target.checked);setConfirmedExpense(false);}} /> Also record actual spending</label>
      {spend && <><label>Actual amount spent (₹)<input name="expense" type="number" inputMode="decimal" min=".01"
        max="100000" step=".01" value={enteredExpense ?? suggestedExpense} onChange={event => {setEnteredExpense(event.target.value);setConfirmedExpense(false);}} required /></label>
        {suggestedExpense && <small>Starting estimate for these portions; edit it to match what you actually paid.</small>}
        <label className="toggle-row"><input type="checkbox" checked={confirmedExpense} onChange={event => setConfirmedExpense(event.target.checked)} required /> I confirm this is what I spent.</label></>}
      <button className="button primary" disabled={busy || (spend && !confirmedExpense)}>{busy ? "Saving…" : spend ? "Confirm meal and expense" : "Confirm meal log"}</button>
    </>}</AsyncForm>}
  </Modal>;
}
