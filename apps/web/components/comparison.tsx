"use client";

import { allowedImage } from "./offline";

import { VisualSearch } from "./visual-search";
import { ArrowDownRight, ArrowLeft, ArrowRight, ArrowUpRight, Check, ChefHat, Clock3, MapPin, Plus, ShoppingBasket, Volume2 } from "lucide-react";
import Link from "next/link";
import Image from "next/image";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { Alert, AsyncForm, Blank } from "./common";
import { dadiCue, useDadiPreferences } from "./dadi-settings";
import { api, cash, dateLabel, diets, paise, type Meal } from "./data";
import { channels, type Channel, type Context, type IngredientChoice, type Quote } from "./phase3-data";
import { accepted, formats, readReceipts } from "./scan-files";

type IngredientNeed = IngredientChoice & { required: number; pantry: number; missing: number; source: string | null;
  date: string | null; pack_grams?: number; packs?: number; leftover?: number; purchase?: number; paise_per_kg: number | null;
  url?: string | null; title?: string; freshness?: string; pack_price?: number; image?: string | null; used_cost?:number };
type Option = {
  name: string; channel: Channel | "home" | "mixed"; source: string; confidence: "pantry" | "estimate" | "observation"; checkout: number | null;
  per_serving: number | null; minutes: number | null; minutes_min?: number | null; feasible: boolean; acquisition?: number | null;
  prep: number; effort: string; fees?: number | null; remaining: number | null; recommended?: boolean; explanation?: string;
  reasons: string[]; rows: IngredientNeed[]; url?: string | null; menu_price?: number; observed_at?: string;
  subtotal?: number | null; missing?: string[]; evidence?: Partial<Record<CheckoutCharge, number | null>> & {restaurant?: string; kind?: string; provider?: string};
};
export type Comparison = {
  recipe: string; servings: number; cap: number | null; minutes: number; ingredients: IngredientNeed[];
  recipe_id: string; image: string | null; price_status?: string[];
  request_context?: Record<string, unknown>; preference?: string;
  options: Option[]; unavailable: { name: string; url: string; reason: string }[];
  location: { city: string; area: string; pincode: string };
  local_ranges: { name: string; min: number; max: number; sources: number; freshest: string }[];
  market_observations?: {name:string;market:string;kind:string;date:string;paise_per_kg:number;low?:number;high?:number;url:string}[];
};
type Draft = {recipe_id: string; servings: number; cap: string; minutes: string; pickup: string; preference: string};
type RecipeOption = Pick<Meal,"id"|"name"|"image">;
const chargeFields = { discount: "Discount", packaging: "Packaging", delivery: "Delivery", taxes: "Taxes", platform: "Platform fee" } as const;
type CheckoutCharge = keyof typeof chargeFields | "total";
type CheckoutPreview = Record<CheckoutCharge | "subtotal" | "servings", number | null> & {provider: string; restaurant: string; title: string};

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

export function QuoteForm({ meals, ingredients, recipe, onSaved, standalone = false, initialVendor = "", initialTitle = "" }: {
  meals: RecipeOption[]; ingredients: IngredientChoice[]; recipe: string; onSaved: () => void; standalone?:boolean;
  initialVendor?:string; initialTitle?:string;
}) {
  const [channel, setChannel] = useState<Channel>(initialVendor ? "delivery" : standalone ? "nearby" : "local");
  const [step, setStep] = useState(0);
  const [item, setItem] = useState({ vendor:initialVendor, title:initialTitle, target: "" });
  const prepared = channel === "delivery" || channel === "nearby";
  return <div className="quote-form">
    <StepLine titles={["Source", "Price and availability"]} step={step} />
    <AsyncForm key={step} action={async form => {
      if (step === 0) {
        setItem({ vendor:String(form.get("shop")).trim(), title:String(form.get("title")).trim(), target:String(form.get("target") ?? "") });
        setStep(1);
        return;
      }
      const observed = String(form.get("observed") ?? "");
      await api("food/quotes", "POST", {
        channel, vendor:item.vendor, title:item.title, ingredient_id:prepared ? null : item.target,
        recipe_id:prepared ? item.target || null : null, quantity:Number(form.get("quantity")),
        price:paise(form.get("price")), fees:paise(form.get("fees")), minimum:paise(form.get("minimum")) ?? 0,
        minutes:form.get("eta") ? Number(form.get("eta")) : null, available:form.has("available"),
        diet:prepared ? form.get("diet") || null : null, url:form.get("url") || null,
        evidence:prepared && form.get("quote-kind") !== "quote" ? {kind:form.get("quote-kind")} : null,
        observed_at: observed ? new Date(observed).toISOString() : new Date().toISOString(),
      });
      setStep(0); setItem({vendor:"",title:"",target:""}); onSaved();
    }}>{busy => step === 0 ? <>
      <div className="fields">
        <label>Acquisition method<select value={channel} onChange={event => {setChannel(event.target.value as Channel);setItem({...item,target:""});}}>
          {Object.entries(channels).filter(([id]) => !standalone || id === "nearby" || id === "delivery").map(([id,name]) => <option key={id} value={id}>{name}</option>)}</select></label>
        {!standalone && <label>{prepared ? "Comparable dish" : "Product ingredient"}<select key={channel} name="target" defaultValue={item.target || (prepared ? recipe : "")} required>
          <option value="">Choose {prepared ? "a recipe" : "an ingredient"}</option>{(prepared ? meals : ingredients).map(row =>
            <option key={row.id} value={row.id}>{row.name}</option>)}</select></label>}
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
        {prepared && <label>Price source<select name="quote-kind" defaultValue={standalone ? "menu" : "quote"}><option value="quote">Checkout quote</option><option value="menu">Published menu</option><option value="purchase">Recorded purchase</option></select></label>}
        <label>Product link (optional)<input name="url" type="url" placeholder="https://…" maxLength={500} /></label>
      </div>
      <label className="toggle-row"><input type="checkbox" name="available" defaultChecked /> Available when observed</label>
      <div className="form-actions"><button type="button" className="button secondary" onClick={() => setStep(0)}><ArrowLeft size={16} /> Back</button>
        <button className="button primary" disabled={busy}>{busy ? "Saving…" : "Save price observation"}</button></div>
    </>}</AsyncForm>
  </div>;
}

export function CheckoutImport({ meals, recipe, onSaved, standalone = false }: {meals:RecipeOption[];recipe:string;onSaved:()=>void;standalone?:boolean}) {
  const [preview, setPreview] = useState<CheckoutPreview | null>(null);
  const [progress, setProgress] = useState(0);
  const rupees = (value:number|null) => value === null ? undefined : (value / 100).toFixed(2);
  return <div className="quote-form">
    <StepLine titles={["Read cart", "Review quote"]} step={Number(Boolean(preview))} />
    {!preview ? <AsyncForm action={async form => {
      const file = form.get("checkout-image");
      const pasted = String(form.get("text") ?? "").trim();
      if (!pasted && !(file instanceof File && file.size)) throw new Error("Choose a cart screenshot or paste the visible quote text.");
      const text = pasted || (await readReceipts(accepted([file as File]), false, setProgress))[0];
      setPreview(await api<CheckoutPreview>("food/quotes/preview", "POST", {text}));
    }}>{busy => <>
      <p className="muted">Crop out your address and contact details. Cravo reads the image on this device and sends extracted text for review.</p>
      <label>Checkout screenshot<input name="checkout-image" type="file" accept={formats} disabled={busy} /></label>
      <details><summary>Paste checkout text</summary><label>Visible quote text<textarea name="text" rows={5} maxLength={9000} /></label></details>
      {busy && <progress value={progress} max={1} aria-label="Reading checkout screenshot" />}
      <button className="button primary" disabled={busy}>{busy ? "Reading…" : "Review extracted quote"}</button>
    </>}</AsyncForm> : <AsyncForm action={async form => {
      const amount = (field:string) => paise(form.get(field));
      await api("food/quotes", "POST", {
        channel:"delivery", vendor:form.get("provider"), title:form.get("item"), recipe_id:form.get("recipe") || null,
        price:amount("subtotal"), quantity:Number(form.get("servings")), minutes:form.get("eta") ? Number(form.get("eta")) : null,
        diet:form.get("diet") || null, observed_at:new Date().toISOString(),
        evidence:{kind:"checkout", total:amount("total"), restaurant:form.get("restaurant"),
          ...Object.fromEntries(Object.keys(chargeFields).map(field=>[field,amount(field)]))},
      });
      onSaved();
    }}>{busy => <>
      <p className="muted">Check the dish, serving count and final amount against the cart. A saved quote stays in your account and records no spending.</p>
      <div className="fields">
        <label>Delivery provider<select name="provider" defaultValue={preview.provider || ""} required>
          <option value="">Choose provider</option>
          {["Swiggy Food", "Zomato", "Toing", "Ownly", "Magicpin"].map(name => <option key={name}>{name}</option>)}
        </select></label>
        <label>Restaurant<input name="restaurant" maxLength={80} defaultValue={preview.restaurant} required /></label>
        <label>Cart item<input name="item" maxLength={80} defaultValue={preview.title} required /></label>
        {!standalone && <label>Comparable dish<select name="recipe" defaultValue={recipe} required><option value="">Choose a dish</option>{meals.map(row=><option value={row.id} key={row.id}>{row.name}</option>)}</select></label>}
        <label>Quoted servings<input name="servings" type="number" min={1} max={10} defaultValue={preview.servings ?? undefined} required /></label>
        <label>Menu subtotal (₹)<input name="subtotal" type="number" min=".01" step=".01" defaultValue={rupees(preview.subtotal)} required /></label>
        {Object.entries(chargeFields).map(([field,label])=><label key={field}>{label} (₹)<input name={field} type="number" min={0} step=".01" defaultValue={rupees(preview[field as CheckoutCharge])} /></label>)}
        <label>Final checkout total (₹)<input name="total" type="number" min=".01" step=".01" defaultValue={rupees(preview.total)} required /></label>
        <label>Delivery time (min)<input name="eta" type="number" min={1} max={180} /></label>
        <label>Diet as described by seller<select name="diet"><option value="">Unknown</option>{Object.entries(diets).map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></label>
      </div>
      <label className="toggle-row"><input type="checkbox" required /> I checked these details against the current cart.</label>
      <div className="form-actions"><button type="button" className="button secondary" onClick={()=>setPreview(null)}>Read another</button><button className="button primary" disabled={busy}>Confirm private quote</button></div>
    </>}</AsyncForm>}
  </div>;
}

export function CompareResult({ result, compact = false }: { result:Comparison; compact?:boolean }) {
  const {readAloud} = useDadiPreferences();
  const isFood = (option:Option) => option.channel === "delivery" || (option.channel === "nearby" && option.menu_price != null);
  const optionTitle = (option:Option) => isFood(option) ? option.evidence?.restaurant || option.evidence?.provider || option.name : option.name;
  const options = result.options.filter(option => !isFood(option) || !/falthu[ -]+dhaba/i.test([option.name,option.evidence?.restaurant].join(" ")));
  const best = options.find(option => option.recommended);
  const alternative = best ? options.filter(option => option !== best && option.feasible && option.checkout !== null &&
    best.checkout !== null && option.checkout > best.checkout).sort((a,b) => a.checkout! - b.checkout!)[0] : undefined;
  return <section className="comparison-results" aria-label="Comparison results">
    <div className="comparison-verdict">
      <div>{!compact && allowedImage(result.image) && <Image className="comparison-dish" src={result.image} alt="" width={96} height={72} />}{compact ? <strong>{result.recipe}</strong> : <h2>{result.recipe}</h2>}<p>{result.servings} {result.servings === 1 ? "serving" : "servings"} · {result.minutes} min limit
        {result.cap !== null ? " · " + cash(result.cap) + " available" : ""}</p></div>
      <div><strong>{best ? optionTitle(best) : "No option meets all your limits yet"}</strong>
        <p>{best?.explanation ?? "Review missing prices, equipment, time or your available budget below."}</p>
        {readAloud && <button type="button" className="text-button" onClick={() => dadiCue(best?.explanation ||
          "Review the available prices and time for each option.", "point_right", true, true)}><Volume2 size={16} /> Hear the comparison</button>}
        {alternative && best?.checkout != null && <p>Projected checkout difference of {cash(alternative.checkout! - best.checkout)} vs. {optionTitle(alternative)}.</p>}
        {best && !compact && best.channel === "home" && <Link className="button secondary" href={"/recipes?recipe=" + result.recipe_id}>Open recipe <ArrowRight size={16} /></Link>}</div>
    </div>
    {!!result.price_status?.length && <details className="surface"><summary>Price source details</summary><ul className="option-reasons">{result.price_status.map(message=><li key={message}>{message}</li>)}</ul></details>}
    <div className={compact ? "comparison-ledger" : "comparison-ledger comparison-option-grid"}>{[...options].sort((a,b) => Number(Boolean(b.recommended)) - Number(Boolean(a.recommended))).map(option =>
      <article key={[option.name,option.evidence?.restaurant,option.observed_at].join("|")} className={"acquisition-row " + (option.recommended ? "chosen " : "") + (isFood(option) ? "acquisition-restaurant" : "")}>
        <div className="acquisition-title"><div>
          {isFood(option) && <span className="restaurant-compare-provider">{option.evidence?.provider || (option.channel === "nearby" ? "Nearby meal" : "Prepared meal")}</span>}
          <h3>{optionTitle(option)}</h3>
          {isFood(option) && <><p className="restaurant-compare-dish">{option.name.includes(" · ") ? option.name.split(" · ").slice(1).join(" · ") : result.recipe}</p>
            <p className="restaurant-card-location"><MapPin size={14} aria-hidden />Quote scope: {[result.location.area,result.location.city,result.location.pincode].filter(Boolean).join(" · ") || "Not recorded"}</p></>}
          <p>{option.source}</p>
          {option.observed_at && <p>Observed {dateLabel(option.observed_at,{day:"numeric",month:"short",year:"numeric"})}</p>}</div>
          <span className="chip">{option.confidence === "observation" ? "Observed" : option.confidence === "pantry" ? "From pantry" : "Estimate"}</span></div>
        <dl className="acquisition-facts">
          <div><dt>{isFood(option) && option.checkout === null && option.menu_price != null ? "Menu reference" : option.channel === "home" ? option.missing?.length && option.subtotal != null ? "Priced ingredients only" : "Estimated spending" : option.checkout === null && option.subtotal != null ? option.missing?.length ? "Matched packs subtotal" : "Whole packs subtotal" : "Checkout cash"}</dt><dd>{option.checkout === null ? isFood(option) && option.menu_price != null ? cash(option.menu_price) : option.subtotal != null ? cash(option.subtotal) : "Unknown" : cash(option.checkout)}</dd></div>
          <div><dt>Per serving used</dt><dd>{option.per_serving === null ? "Unknown" : cash(option.per_serving)}</dd></div>
          <div><dt>Total time</dt><dd>{option.minutes === null ? option.minutes_min ? option.minutes_min + "+ min" : "Not quoted" : option.minutes + " min"}</dd></div>
        </dl>
        <p className="muted">{option.effort} · {option.prep} min cooking · {option.acquisition == null ? "acquisition time unknown" : option.acquisition + " min acquisition"}
          {option.fees != null && " · " + cash(option.fees) + " fees"}
          {option.remaining != null && " · " + cash(option.remaining) + " budget after checkout"}</p>
        {option.menu_price !== undefined && <p className="muted">Recorded menu subtotal {cash(option.menu_price)}</p>}
        {isFood(option) && <details><summary>Price source details</summary><p>{option.evidence?.provider ?? option.name} · {option.source}</p>{option.evidence?.restaurant && <p>{option.evidence.restaurant}</p>}</details>}
        {option.evidence && <p className="muted">{Object.entries(chargeFields).flatMap(([field,label])=>{
          const amount=option.evidence?.[field as CheckoutCharge]; return amount != null ? [`${label} ${cash(amount)}`] : [];
        }).join(" · ")}</p>}
        {!!option.reasons.length && <ul className="option-reasons">{option.reasons.map(reason => <li key={reason}>{reason}</li>)}</ul>}
        {!!option.rows.length && <details className="acquisition-detail"><summary>Ingredient quantities and prices</summary>
          <ul>{option.rows.map(row => <li key={row.id}><strong>{row.name}</strong><span>{row.missing} g needed
            {row.pack_grams != null ? ` · ${row.packs} × ${row.pack_grams} g · ${row.leftover} g left over · ${cash(row.purchase!)}` :
              ` · ${row.pantry} g in pantry`}{row.paise_per_kg != null ? ` · ${cash(row.paise_per_kg)}/kg` : ""}</span>
            {row.title && <span className="pack-product">{allowedImage(row.image) && <Image src={row.image} alt="" width={38} height={38} unoptimized />}{row.title}</span>}
            {row.source && <small>{row.source}{row.date && " · " + dateLabel(row.date)}{row.freshness === "historical" ? " · Historical" : ""}{row.pack_price != null ? ` · ${cash(row.pack_price)} per pack` : ""}{row.source === "Rewalto shelf observation" ? " · In stock when observed" : ""}</small>}
            {row.used_cost !== undefined && <small>Value of the portion used {cash(row.used_cost)}</small>}
            {row.url && <a href={row.url} target="_blank" rel="noreferrer" className="text-button">Open listing <ArrowUpRight size={13} /></a>}{row.missing > 0 && !row.url && <Link href={{pathname:"/compare",query:{q:row.name.includes("(atta)") ? "atta" : row.name.split(" (")[0], required_g:row.missing}}} className="text-button">Compare packs <ArrowUpRight size={13} /></Link>}</li>)}</ul>
        </details>}
        {!compact && option.channel === "home" && <div className="offer-actions"><Link className="button primary" href={"/recipes?recipe=" + result.recipe_id}>Cook this meal <ArrowRight size={16}/></Link>{option.rows.some(row=>row.missing > 0) && <Link className="button secondary" href={{pathname:"/compare",query:{q:option.rows.find(row=>row.missing > 0)?.name.split(" (")[0]}}}>Find ingredients <ShoppingBasket size={16}/></Link>}</div>}
        {option.url && <a href={option.url} target="_blank" rel="noreferrer" className="text-button">Open listing <ArrowUpRight size={15} /></a>}
      </article>)}</div>
    {!!result.local_ranges.length && <section className="surface"><h2>Local price ranges</h2>
      <ul className="work-rows">{result.local_ranges.map(row => <li key={row.name}>
        <span><strong>{row.name}</strong><small>{row.sources} shops you recorded · newest {dateLabel(row.freshest)}</small></span>
        <span>{cash(row.min)}–{cash(row.max)}/kg</span></li>)}</ul></section>}
    {!!result.market_observations?.length && <section className="surface"><h2>Market observations</h2>
      <ul className="work-rows">{result.market_observations.map((row,index)=><li key={`${row.url}-${index}`}>
        <span><strong>{row.name} · {row.market}</strong><small>{row.kind} · {dateLabel(row.date)}</small></span>
        <span>{row.low !== undefined && row.high !== undefined ? `${cash(row.low)}–${cash(row.high)}` : cash(row.paise_per_kg)}/kg</span>
        <a className="text-button" href={row.url} target="_blank" rel="noreferrer">Source <ArrowUpRight size={14} /></a>
      </li>)}</ul></section>}
    {!compact && <Link className="button secondary" href={{pathname:"/compare",query:{mode:"prepared",q:result.recipe}}}>Compare restaurant prices <ArrowUpRight size={16}/></Link>}
    {!!result.unavailable.length && <details className="surface unavailable">
      <summary>Optional source availability details</summary>
      <ul>{result.unavailable.map(provider => <li key={provider.name}><a href={provider.url} target="_blank" rel="noreferrer"
        className="text-button">{provider.name} <ArrowUpRight size={14} /></a><span className="muted">{provider.reason}</span></li>)}</ul>
    </details>}
  </section>;
}

export function OnlinePacks({ pincode, query = "" }: {pincode:string;query?:string}) {
  const [term,setTerm] = useState(query);
  const router = useRouter();
  const search = (value:string) => {
    if(value.trim().length < 2) return;
    router.push("/compare?" + new URLSearchParams({q:value.trim().slice(0,80)}));
  };
  return <section className="surface online-packs">
    <h3>Compare grocery packs</h3>
    <p className="muted">See published pack prices, quantity estimates and store links in one place.{!pincode && " You can set your delivery pincode there."}</p>
    <div className="offer-actions">
      <VisualSearch scope="groceries" label="Search online grocery packs" value={term}
        placeholder="Basmati rice" onSearch={value => {setTerm(value.slice(0,80));search(value);}} />
      {term.trim().length >= 2 && <Link className="button primary" href={{pathname:"/compare",query:{q:term}}}><ShoppingBasket size={16}/> Compare packs <ArrowRight size={16}/></Link>}
    </div>
  </section>;
}

export function ComparisonPage(props: {city:string;usualMinutes:number}) {
  const params = useSearchParams();
  return <ComparisonWorkflow key={params.toString()} {...props} params={params} />;
}

function ComparisonWorkflow({ city, usualMinutes, params }: {
  city:string; usualMinutes:number; params:ReturnType<typeof useSearchParams>;
}) {
  const [meals, setMeals] = useState<RecipeOption[]>([]);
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
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [status, setStatus] = useState("");
  useEffect(() => {
    const stop = new AbortController();
    const call = <T,>(path: string) => api<T>(path,"GET",undefined,stop.signal);
    Promise.all([call<RecipeOption[]>("recipes?picker=1"),call<IngredientChoice[]>("food/ingredients"),call<Quote[]>("food/quotes"),call<Context>("food/context")])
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
          setDraft({...draft,servings:Number(form.get("servings"))});
          setStep(1);setResult(null);return;
        }
        const next = {...draft,cap:String(form.get("cap")),minutes:String(form.get("minutes")),
          pickup:String(form.get("pickup")),preference:String(form.get("preference"))};
        setDraft(next);
        if (!meals.some(meal => meal.id === draft.recipe_id)) throw new Error("Choose a meal from the catalog first.");
        setResult(await api<Comparison>("food/compare","POST",{
          recipe_id:next.recipe_id,servings:next.servings,cap:paise(next.cap),minutes:Number(next.minutes),
          local_minutes:next.pickup ? Number(next.pickup) : null,preference:next.preference || null,
          refresh_prices:true,
        }));
      }}>{busy => step === 0 ? <>
        <div className="fields"><div><VisualSearch scope="recipes" label="Choose a dish"
          value={meals.find(meal => meal.id === draft.recipe_id)?.name} choices={meals}
          onPick={meal => setDraft({...draft,recipe_id:meal.id})} /></div>
          <label>Servings<input name="servings" type="number" min={1} max={10} defaultValue={draft.servings} required /></label></div>
        <button className="button primary" disabled={!draft.recipe_id}>Continue to limits <ArrowRight size={17} /></button>
      </> : <>
        <p className="comparison-selection"><ChefHat size={18} />{meals.find(row => row.id === draft.recipe_id)?.name ?? "Selected meal"} · {draft.servings} serving{draft.servings === 1 ? "" : "s"}</p>
        <div className="fields"><label>Maximum checkout (₹)<input name="cap" type="number" min={0} max="100000" step=".01" defaultValue={draft.cap} placeholder="Use today’s allowance" /></label>
          <label>Total time (minutes)<input name="minutes" type="number" min={1} max={180} defaultValue={draft.minutes} required /></label>
          <label>Shopping / pickup time (minutes)<input name="pickup" type="number" min={0} max={180} defaultValue={draft.pickup} placeholder="Enter 0 if no trip needed" /><small>Cooking time is included automatically. Leave blank to see a cooking-time minimum; enter your own shopping estimate for the full time.</small></label>
          <label>What matters most?<select name="preference" defaultValue={draft.preference}>
            <option value="">Use my preference</option><option value="balanced">Balance cost and time</option>
            <option value="low-cost">Spend less now</option><option value="convenience">Save time</option></select></label></div>
        <div className="form-actions"><button type="button" className="button secondary" onClick={() => setStep(0)}><ArrowLeft size={17} /> Edit meal</button>
          <button className="button primary" disabled={busy || !meals.length}>{busy ? "Comparing…" : "Compare options"}<ArrowDownRight size={17} /></button></div>
      </>}</AsyncForm>
    </section>
    <div aria-live="polite">{result && <CompareResult result={result} />}</div>
    <OnlinePacks pincode={context?.pincode ?? ""} />
    <section className="surface observation-section" id="private-quotes">
      <div className="section-heading"><div><h2><ShoppingBasket size={21} />Your price observations</h2>
        <p className="muted">Record a real shop, grocery pack or prepared-meal quote to compare it.</p></div>
        <div className="form-actions"><button className="button secondary" aria-expanded={quoteOpen} onClick={() => {setQuoteOpen(value => !value);setCheckoutOpen(false);}}><Plus size={17} />Add quote</button>
          <button className="button secondary" aria-expanded={checkoutOpen} onClick={() => {setCheckoutOpen(value => !value);setQuoteOpen(false);}}>Import checkout screenshot</button></div></div>
      {checkoutOpen && <CheckoutImport meals={meals} recipe={draft.recipe_id} onSaved={() => {
        setRevision(value => value + 1);setCheckoutOpen(false);setResult(null);setStatus("Private checkout quote saved. Run the comparison to include it.");
      }} />}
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
