"use client";

import { ArrowDownRight, ArrowLeft, ArrowRight, ArrowUpRight, Check, ChefHat, Clock3, MapPin, Plus, ShoppingBasket } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { Alert, AsyncForm, Blank } from "./common";
import { api, cash, dateLabel, diets, paise, type Meal } from "./data";
import { channels, type Channel, type Context, type IngredientChoice, type Quote } from "./phase3-data";

type IngredientNeed = IngredientChoice & { required: number; pantry: number; missing: number; source: string | null;
  date: string | null; pack_grams?: number; packs?: number; leftover?: number; purchase?: number; paise_per_kg: number | null;
  url?: string | null };
type Option = {
  name: string; channel: Channel | "home" | "mixed"; source: string; confidence: "pantry" | "estimate" | "observation"; checkout: number | null;
  per_serving: number | null; minutes: number | null; feasible: boolean; acquisition?: number | null;
  prep: number; effort: string; fees?: number | null; remaining: number | null; recommended?: boolean; explanation?: string;
  reasons: string[]; rows: IngredientNeed[]; url?: string | null; menu_price?: number; observed_at?: string;
};
export type Comparison = {
  recipe: string; servings: number; cap: number | null; minutes: number; ingredients: IngredientNeed[];
  request_context?: Record<string, unknown>; preference?: string;
  options: Option[]; unavailable: { name: string; url: string; reason: string }[];
  location: { city: string; area: string; pincode: string };
  local_ranges: { name: string; min: number; max: number; sources: number; freshest: string }[];
};
type Draft = {recipe_id: string; servings: number; cap: string; minutes: string; pickup: string; preference: string};

export function StepLine({ titles, step }: { titles:string[]; step:number }) {
  return <ol className="step-line" aria-label="Progress">{titles.map((title,index) =>
    <li key={title} aria-current={index === step ? "step" : undefined} className={index < step ? "done" : ""}>
      <span aria-hidden="true">{index < step ? <Check size={13} /> : index + 1}</span>{title}
    </li>)}</ol>;
}

export function DiscoveryLinks({ city, area, pincode }: {city:string;area:string;pincode:string}) {
  const place = [area, city, pincode].filter(Boolean).join(" ");
  return <div className="location-links"><MapPin size={17} />
    {[["Kirana shops", "grocery shops"], ["Nearby meals", "canteens and affordable food"]].map(([label, term]) =>
      <a key={label} className="text-button" href={"https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(term + " near " + place)}
        target="_blank" rel="noreferrer">{label} <ArrowUpRight size={14} /></a>)}</div>;
}

function QuoteForm({ meals, ingredients, recipe, onSaved }: {
  meals: Meal[]; ingredients: IngredientChoice[]; recipe: string; onSaved: () => void;
}) {
  const [channel, setChannel] = useState<Channel>("local");
  const [step, setStep] = useState(0);
  const [item, setItem] = useState({ vendor:"", title:"", target: "" });
  const prepared = channel === "delivery" || channel === "nearby";
  return <div className="quote-form">
    <StepLine titles={["Source", "Price and availability"]} step={step} />
    <AsyncForm key={step} action={async form => {
      if (step === 0) {
        setItem({ vendor:String(form.get("shop")).trim(), title:String(form.get("title")).trim(), target:String(form.get("target")) });
        setStep(1);
        return;
      }
      const observed = String(form.get("observed") ?? "");
      await api("food/quotes", "POST", {
        channel, vendor:item.vendor, title:item.title, ingredient_id:prepared ? null : item.target,
        recipe_id:prepared ? item.target : null, quantity:Number(form.get("quantity")),
        price:paise(form.get("price")), fees:paise(form.get("fees")), minimum:paise(form.get("minimum")) ?? 0,
        minutes:form.get("eta") ? Number(form.get("eta")) : null, available:form.has("available"),
        diet:prepared ? form.get("diet") || null : null, url:form.get("url") || null,
        observed_at: observed ? new Date(observed).toISOString() : new Date().toISOString(),
      });
      setStep(0); setItem({vendor:"",title:"",target:""}); onSaved();
    }}>{busy => step === 0 ? <>
      <div className="fields">
        <label>Acquisition method<select value={channel} onChange={event => {setChannel(event.target.value as Channel);setItem({...item,target:""});}}>
          {Object.entries(channels).map(([id,name]) => <option key={id} value={id}>{name}</option>)}</select></label>
        <label>{prepared ? "Comparable dish" : "Product ingredient"}<select key={channel} name="target" defaultValue={item.target || (prepared ? recipe : "")} required>
          <option value="">Choose {prepared ? "a recipe" : "an ingredient"}</option>{(prepared ? meals : ingredients).map(row =>
            <option key={row.id} value={row.id}>{row.name}</option>)}</select></label>
      </div>
      <div className="fields">
        <label>Store or provider<input name="shop" placeholder="Your kirana, canteen or delivery app" maxLength={70} defaultValue={item.vendor} required /></label>
        <label>Listing name<input name="title" placeholder="Name shown on the shelf or menu" maxLength={80} defaultValue={item.title} required /></label>
      </div>
      <button className="button primary">Continue to price <ArrowRight size={17} /></button>
    </> : <>
      <div className="fields">
        <label>{prepared ? "Quoted servings" : "Pack weight (g)"}<input name="quantity" type="number" min={1} max={prepared ? 10 : 50000} defaultValue={prepared ? 1 : undefined} required /></label>
        <label>{prepared ? "Menu subtotal (₹)" : "Pack price (₹)"}<input name="price" type="number" min=".01" max="100000" step=".01" required /></label>
        <label>Checkout fees (₹)<input name="fees" type="number" min={0} max="100000" step=".01" placeholder="Blank if unknown. Enter 0 if none." /></label>
        <label>Minimum order (₹)<input name="minimum" type="number" min={0} max="100000" step=".01" defaultValue={0} /></label>
        <label>Pickup or delivery time (min)<input name="eta" type="number" min={1} max={180} placeholder="Leave blank if unknown" /></label>
        <label>Observation time<input name="observed" type="datetime-local" /><small>Defaults to now.</small></label>
        {prepared && <label>Diet as described by seller<select name="diet"><option value="">Unknown</option>
          {Object.entries(diets).filter(([id]) => id !== "omnivore").map(([id,label]) => <option value={id} key={id}>{label}</option>)}
          <option value="omnivore">Contains meat or fish</option></select></label>}
        <label>Product link (optional)<input name="url" type="url" placeholder="https://…" maxLength={500} /></label>
      </div>
      <label className="toggle-row"><input type="checkbox" name="available" defaultChecked /> Available when observed</label>
      <div className="form-actions"><button type="button" className="button secondary" onClick={() => setStep(0)}><ArrowLeft size={16} /> Back</button>
        <button className="button primary" disabled={busy}>{busy ? "Saving…" : "Save price observation"}</button></div>
    </>}</AsyncForm>
  </div>;
}

export function CompareResult({ result, compact = false }: { result:Comparison; compact?:boolean }) {
  const best = result.options.find(option => option.recommended);
  const alternative = best ? result.options.filter(option => option !== best && option.feasible && option.checkout !== null &&
    best.checkout !== null && option.checkout > best.checkout).sort((a,b) => a.checkout! - b.checkout!)[0] : undefined;
  return <section className="comparison-results" aria-label="Comparison results">
    <div className="comparison-verdict">
      <div>{compact ? <strong>{result.recipe}</strong> : <h2>{result.recipe}</h2>}<p>{result.servings} {result.servings === 1 ? "serving" : "servings"} · {result.minutes} min limit
        {result.cap !== null ? " · " + cash(result.cap) + " available" : ""}</p></div>
      <div><strong>{best ? best.name : "No option meets all your limits yet"}</strong>
        <p>{best?.explanation ?? "Review missing prices, equipment, time or your available budget below."}</p>
        {alternative && best?.checkout != null && <p>Projected checkout difference of {cash(alternative.checkout! - best.checkout)} vs. {alternative.name}.</p>}</div>
    </div>
    <div className="comparison-ledger">{[...result.options].sort((a,b) => Number(Boolean(b.recommended)) - Number(Boolean(a.recommended))).map(option =>
      <article key={option.name} className={"acquisition-row " + (option.recommended ? "chosen" : "")}>
        <div className="acquisition-title"><div><h3>{option.name}</h3><p>{option.source}</p>
          {option.observed_at && <p>Observed {dateLabel(option.observed_at)}</p>}</div>
          <span className="chip">{option.confidence === "observation" ? "Your observation" : option.confidence === "pantry" ? "From pantry" : "Estimate"}</span></div>
        <dl className="acquisition-facts">
          <div><dt>Checkout cash</dt><dd>{option.checkout === null ? "Unknown" : cash(option.checkout)}</dd></div>
          <div><dt>Per serving used</dt><dd>{option.per_serving === null ? "Unknown" : cash(option.per_serving)}</dd></div>
          <div><dt>Total time</dt><dd>{option.minutes === null ? "Unknown" : option.minutes + " min"}</dd></div>
        </dl>
        <p className="muted">{option.effort} · {option.prep} min cooking · {option.acquisition == null ? "acquisition time unknown" : option.acquisition + " min acquisition"}
          {option.fees != null && " · " + cash(option.fees) + " fees"}
          {option.remaining != null && " · " + cash(option.remaining) + " budget after checkout"}</p>
        {option.menu_price !== undefined && <p className="muted">Recorded menu subtotal {cash(option.menu_price)}</p>}
        {!!option.reasons.length && <ul className="option-reasons">{option.reasons.map(reason => <li key={reason}>{reason}</li>)}</ul>}
        {!!option.rows.length && <details className="acquisition-detail"><summary>Ingredient quantities and prices</summary>
          <ul>{option.rows.map(row => <li key={row.id}><strong>{row.name}</strong><span>{row.missing} g needed
            {row.pack_grams != null ? ` · ${row.packs} × ${row.pack_grams} g · ${row.leftover} g left over · ${cash(row.purchase!)}` :
              ` · ${row.pantry} g in pantry`}{row.paise_per_kg != null ? ` · ${cash(row.paise_per_kg)}/kg` : ""}</span>
            {row.source && <small>{row.source}{row.date && " · " + dateLabel(row.date)}</small>}
            {row.url && <a href={row.url} target="_blank" rel="noreferrer" className="text-button">Open listing <ArrowUpRight size={13} /></a>}</li>)}</ul>
        </details>}
        {option.url && <a href={option.url} target="_blank" rel="noreferrer" className="text-button">Open listing <ArrowUpRight size={15} /></a>}
      </article>)}</div>
    {!!result.local_ranges.length && <section className="surface"><h2>Local price ranges</h2>
      <ul className="work-rows">{result.local_ranges.map(row => <li key={row.name}>
        <span><strong>{row.name}</strong><small>{row.sources} shops you recorded · newest {dateLabel(row.freshest)}</small></span>
        <span>{cash(row.min)}–{cash(row.max)}/kg</span></li>)}</ul></section>}
    <details className="surface unavailable">
      <summary>Providers without matching offers</summary>
      <ul>{result.unavailable.map(provider => <li key={provider.name}><a href={provider.url} target="_blank" rel="noreferrer"
        className="text-button">{provider.name} <ArrowUpRight size={14} /></a><span className="muted">{provider.reason}</span></li>)}</ul>
    </details>
  </section>;
}

export function OnlinePacks({ pincode, query = "" }: {pincode:string;query?:string}) {
  const [packs,setPacks]=useState<{id:string;title:string;vendor:string;pack:string;price:number|null;paise_per_kg:number|null;
    available:boolean|null;fresh:boolean;observed_at:string;url:string|null;source:string}[]>();
  return <details className="surface online-packs">
    <summary>Search online grocery packs</summary>
    <p className="muted">Rewalto observations show shelf prices, stock signals and dates. Record an all-in quote before using a listing in your comparison.</p>
    {!pincode ? <Link className="text-button" href="/settings">Set a pincode <ArrowUpRight size={15} /></Link> :
      <AsyncForm action={async form => setPacks(await api("food/packs?" + new URLSearchParams({q:String(form.get("q")).trim()})))}>
        {busy => <><label>Product or ingredient for {pincode}<input name="q" required maxLength={80} placeholder="Basmati rice" defaultValue={query} /></label>
        <button className="button primary" disabled={busy}><ShoppingBasket size={16} />{busy?"Searching…":"Search pack prices"}</button></>}</AsyncForm>}
    {packs && (packs.length ? <ul className="work-rows">{packs.map((offer,index) => <li key={offer.id+index}>
      <span><strong>{offer.title}</strong><small>{offer.vendor} · {offer.pack || "Unknown size"} · {offer.source} · {dateLabel(offer.observed_at)}
        {offer.fresh ? "" : " · Outdated"} · {offer.available===true?"In stock":offer.available===false?"Out of stock":"Stock unknown"}</small></span>
      <span>{offer.price!==null?cash(offer.price):"Price unavailable"}{offer.paise_per_kg!==null && <small>{cash(offer.paise_per_kg)}/kg</small>}</span>
      {offer.url && <a className="text-button" href={offer.url} target="_blank" rel="noreferrer">View listing <ArrowUpRight size={14} /></a>}
    </li>)}</ul> : <Blank title="No matching observations for this pincode" />)}
  </details>;
}

export function ComparisonPage(props: {city:string;usualMinutes:number}) {
  const params = useSearchParams();
  return <ComparisonWorkflow key={params.toString()} {...props} params={params} />;
}

function ComparisonWorkflow({ city, usualMinutes, params }: {
  city:string; usualMinutes:number; params:ReturnType<typeof useSearchParams>;
}) {
  const [meals, setMeals] = useState<Meal[]>([]);
  const [ingredients, setIngredients] = useState<IngredientChoice[]>([]);
  const [quotes, setQuotes] = useState<Quote[]>([]);
  const [context, setContext] = useState<Context | null>(null);
  const [failure, setFailure] = useState("");
  const [revision, setRevision] = useState(0);
  const [draft, setDraft] = useState<Draft>({recipe_id:params.get("recipe") ?? "", servings:Math.max(1, Math.min(10, Number(params.get("servings")) || 1)),
    cap:params.get("cap") ?? "", minutes:params.get("minutes") ?? String(usualMinutes), pickup:"", preference:""});
  const [step, setStep] = useState(params.get("recipe") ? 1 : 0);
  const [result, setResult] = useState<Comparison | null>(null);
  const [quoteOpen, setQuoteOpen] = useState(false);
  const [status, setStatus] = useState("");
  useEffect(() => {
    const stop = new AbortController();
    const call = <T,>(path: string) => api<T>(path,"GET",undefined,stop.signal);
    Promise.all([call<Meal[]>("recipes"),call<IngredientChoice[]>("food/ingredients"),call<Quote[]>("food/quotes"),call<Context>("food/context")])
      .then(([m,i,q,c]) => {setMeals(m);setIngredients(i);setQuotes(q);setContext(c);setFailure("");})
      .catch(error => {if (!stop.signal.aborted) setFailure(error.message);});
    return () => stop.abort();
  }, [revision]);
  return <div className="phase3-page">
    {failure && <><Alert>{failure}</Alert><button className="button secondary" onClick={() => setRevision(value => value + 1)}>Try again</button></>}
    <section className="surface comparison-setup">
      <div className="section-heading"><div><h2>Build a comparison</h2>
        <p className="muted">{[context?.area, city, context?.pincode].filter(Boolean).join(" · ")}</p></div>
        <Link href="/settings" className="text-button"><MapPin size={16} /> Edit location</Link></div>
      <StepLine titles={["Choose a meal", "Set your limits"]} step={step} />
      <AsyncForm key={step} action={async form => {
        if (!step) {
          setDraft({...draft,recipe_id:String(form.get("recipe")),servings:Number(form.get("servings"))});
          setStep(1);setResult(null);return;
        }
        const next = {...draft,cap:String(form.get("cap")),minutes:String(form.get("minutes")),
          pickup:String(form.get("pickup")),preference:String(form.get("preference"))};
        setDraft(next);
        if (!meals.some(meal => meal.id === draft.recipe_id)) throw new Error("Choose a meal from the catalog first.");
        setResult(await api<Comparison>("food/compare","POST",{
          recipe_id:next.recipe_id,servings:next.servings,cap:paise(next.cap),minutes:Number(next.minutes),
          local_minutes:next.pickup ? Number(next.pickup) : null,preference:next.preference || null,
        }));
      }}>{busy => step === 0 ? <>
        <div className="fields"><label>Dish<select name="recipe" defaultValue={draft.recipe_id} required>
          <option value="">Select a dish</option>{meals.map(meal => <option value={meal.id} key={meal.id}>{meal.name}</option>)}</select></label>
          <label>Servings<input name="servings" type="number" min={1} max={10} defaultValue={draft.servings} required /></label></div>
        <button className="button primary" disabled={!meals.length}>Continue to limits <ArrowRight size={17} /></button>
      </> : <>
        <p className="comparison-selection"><ChefHat size={18} />{meals.find(row => row.id === draft.recipe_id)?.name ?? "Selected meal"} · {draft.servings} serving{draft.servings === 1 ? "" : "s"}</p>
        <div className="fields"><label>Maximum checkout (₹)<input name="cap" type="number" min={0} max="100000" step=".01" defaultValue={draft.cap} placeholder="Use today’s allowance" /></label>
          <label>Total time (minutes)<input name="minutes" type="number" min={1} max={180} defaultValue={draft.minutes} required /></label>
          <label>Local pickup time (minutes)<input name="pickup" type="number" min={0} max={180} defaultValue={draft.pickup} placeholder="Optional personal estimate" /></label>
          <label>What matters most?<select name="preference" defaultValue={draft.preference}>
            <option value="">Use my preference</option><option value="balanced">Balance cost and time</option>
            <option value="low-cost">Spend less now</option><option value="convenience">Save time</option></select></label></div>
        <div className="form-actions"><button type="button" className="button secondary" onClick={() => setStep(0)}><ArrowLeft size={17} /> Edit meal</button>
          <button className="button primary" disabled={busy || !meals.length}>{busy ? "Comparing…" : "Compare options"}<ArrowDownRight size={17} /></button></div>
      </>}</AsyncForm>
    </section>
    <div aria-live="polite">{result && <CompareResult result={result} />}</div>
    <OnlinePacks pincode={context?.pincode ?? ""} />
    <section className="surface observation-section">
      <div className="section-heading"><div><h2><ShoppingBasket size={21} />Your price observations</h2>
        <p className="muted">Record a real shop, grocery pack or prepared-meal quote to compare it.</p></div>
        <button className="button secondary" aria-expanded={quoteOpen} onClick={() => setQuoteOpen(value => !value)}><Plus size={17} />Add quote</button></div>
      {quoteOpen && <QuoteForm meals={meals} ingredients={ingredients} recipe={draft.recipe_id} onSaved={() => {
        setRevision(value => value + 1);setQuoteOpen(false);setResult(null);setStatus("Observation saved. Run the comparison to include it.");
      }} />}
      {status && <p role="status" className="muted">{status}</p>}
      {!quotes.length && !quoteOpen && <Blank title="No recorded quotes yet" />}
      {!!quotes.length && <ul className="work-rows">{quotes.map(quote => <li key={quote.id}>
        <span><strong>{quote.vendor} · {quote.title}</strong><small>
          {channels[quote.channel]} · {quote.quantity}{quote.channel === "local" || quote.channel === "groceries" ? " g" : " serving(s)"} · {quote.area || quote.city} · {dateLabel(quote.observed_at)}
        </small></span><span>{cash(quote.price)} <small>{quote.fresh ? "Recent" : "Outdated"}</small></span>
        <AsyncForm action={async () => {await api("food/quotes/"+quote.id,"DELETE");setRevision(value=>value+1);setResult(null);}}>
          {busy => <button className="text-button danger" disabled={busy} aria-label={"Remove quote " + quote.title}>Remove</button>}</AsyncForm>
      </li>)}</ul>}
      <DiscoveryLinks city={city} area={context?.area ?? ""} pincode={context?.pincode ?? ""} />
    </section>
  </div>;
}
