"use client";

import { ArrowLeft, ArrowRight, ArrowUpRight, Beef, Bookmark, Check, Clock3, Flame, Leaf, MapPin, Plus, ShoppingBasket, SlidersHorizontal, Utensils, XCircle } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { Alert, AsyncForm, Blank, Modal, PhotoCredit } from "./common";
import { OnlinePacks, StepLine } from "./comparison";
import { api, cash, dateLabel, diets, tools, type ImageCredit, type Meal, type Nutrients } from "./data";
import { CookingSteps, RecipeVideos, SaveRecipe } from "./recipe-tools";
import { FoodImage } from "./food-image";
import { VisualSearch } from "./visual-search";
import { DishSteps, DishValue, FoodPriceLink, type DishStep } from "./dish-detail";
import styles from "./food-experience.module.css";

export type CataloguePart = {
  id: string | null; name: string; grams: number | null; measure: string | null;
  image: string | null; category?: string; pantry?: number; nutrients?: Nutrients; nutrition_url?: string;
};
type SourceRecipe = {
  id: string; name: string; status: "source" | "personal"; description: string; image: string | null;
  diet: null; minutes: number | null; cost: null; pricing: "missing"; cuisine: string | null;
  category: string | null; source: string | null; source_url: string | null; observed_at: string | null;
  source_license?: string;
  image_source: string | null; stale: boolean; saved: boolean; video: string | null; servings: number | null;
  instructions: string[]; ingredients: CataloguePart[];
};
export type CatalogueMeal = Meal & {
  status: "catalogued"; saved: boolean; cuisine: string | null; image_source: string | null;
  ingredients: (Meal["ingredients"][number] & CataloguePart)[];
};
type Recipe = CatalogueMeal | SourceRecipe;
type Ingredient = {
  id: string; name: string; image: string | null; nutrients: Nutrients; nutrition_source: string;
  nutrition_url: string | null; image_credit?:ImageCredit|null; allergens: string[]; known: boolean; pantry: number;
  price: { paise_per_kg: number; source: string; observed_on: string; city: string; stale: boolean } | null;
  recipes?: { id: string; name: string }[]; pincode?: string;
};
type Page<T> = { items: T[]; next_offset: number | null; total: number; state?: "ready" | "restricted" | "unavailable" };
type Panel = "local" | "saved" | "ingredients" | "products";
const DiscoverProducts = dynamic(() => import("./discover-products").then(module => module.DiscoverProducts));
type Selection = { type: "recipe" | "ingredient"; id: string };
type Props = { onMeal: (meal: Meal) => void; identity: string };

export function RecipeCard({ meal, onOpen, children }: {
  meal: Recipe | Meal; onOpen: () => void; children?: React.ReactNode;
}) {
  const status = "status" in meal ? meal.status : "catalogued";
  const energy = "nutrition" in meal && meal.nutrition_complete !== false && Number.isFinite(meal.nutrition?.calories) ? Math.round(meal.nutrition.calories) : null;
  return <article className={"catalog-card " + styles.recipeCard}>
    <div className="catalog-card-dish">
      <button className="catalog-card-main" type="button" onClick={onOpen} aria-label={"View " + meal.name}>
        <div className={styles.cardPhoto}>
          <FoodImage food={meal} />
          <span className={styles.photoBadges}>
            {meal.minutes != null && <span><Clock3 size={14} /> {meal.minutes} min</span>}
            {energy != null && <span title="Estimated calories per serving"><Flame size={14} /> {energy} kcal</span>}
          </span>
        </div>
        <span className="catalog-title">{meal.name} <ArrowUpRight size={18} /></span>
        <span className="catalog-card-copy">
          <span className={styles.cardTags}>
            {meal.diet && <span><Leaf size={13} /> {diets[meal.diet]}</span>}
            {"cuisine" in meal && meal.cuisine && <span>{meal.cuisine}</span>}
            {status === "personal" && <span>My recipe</span>}
          </span>
          <span className={"catalog-price " + styles.cardPrice + (meal.cost == null || meal.pricing === "stale" ? " catalog-price-unverified" : "")}>
            {meal.cost == null || meal.pricing === "stale" ? "Cost unverified" : <><strong>{cash(meal.cost)}</strong><small> est. / serving</small></>}
            <span className={styles.viewCue}>Details <ArrowRight size={15} /></span>
          </span>
        </span>
      </button>
    </div>
    {children}
  </article>;

}

export function FoodSkeleton({ count = 3, label = "Loading recipes" }: { count?: number; label?: string }) {
  return <div className="catalog-grid" role="status" aria-label={label}>
    {Array.from({ length: count }, (_, index) => <div className="catalog-card food-skeleton" key={index} aria-hidden />)}
  </div>;
}

export function IngredientFacts({ nutrients }: { nutrients: Nutrients }) {
  return <div className="nutrition-chips" aria-label="Estimated nutrients per 100 grams">
    {nutrients.calories != null && <span>{nutrients.calories} kcal</span>}
    {nutrients.protein != null && <span>{nutrients.protein} g protein</span>}
    {nutrients.fibre != null && <span>{nutrients.fibre} g fibre</span>}
  </div>;
}

export function RecipeIngredientCard({ part, servings, onLeave, price, observed }: {
  part: CataloguePart; servings: number; onLeave?: () => void; price?: number | null; observed?: string | null;
}) {
  const amount = part.grams == null ? part.measure : Math.round(part.grams * servings * 10) / 10 + " g";
  const needed = part.grams == null ? null : Math.round(part.grams * servings * 10) / 10;
  const stock = typeof part.pantry==="number" && Number.isFinite(part.pantry) ? part.pantry : undefined;
  const enough = stock !== undefined && needed != null && stock >= needed;
  const shortage = needed == null || stock === undefined ? null : Math.max(0, Math.round((needed - stock) * 10) / 10);
  const missingQuery = shortage !== null && shortage > 0 ? {q:part.name.split(" (")[0],required_g:Math.ceil(shortage)} : null;
  return <div className={"ingredient-card " + (shortage == null ? "" : enough ? styles.stockAvailable : styles.stockMissing)}>
    <FoodImage food={part} ingredient />
    <div>
      {part.id ? <Link href={"/recipes?ingredient=" + part.id} onClick={onLeave} className="text-button">{part.name} <ArrowUpRight size={13} /></Link> :
        <strong>{part.name}</strong>}
      {amount && <small>{amount}</small>}
      {shortage !== null && <span className={styles.stockBadge}>{enough ? <Check size={14} /> : <XCircle size={14} />}{enough ? "Available" : "Missing " + shortage + " g"}</span>}
      {stock !== undefined && <small>{stock} g in pantry{needed !== null ? ` · ${needed} g needed` : ""}</small>}
      {price != null && <small>{cash(price * servings)} est.{observed && " · " + dateLabel(observed)}</small>}
      {part.nutrients?.protein != null && <small>{part.nutrients.protein} g protein per 100 g</small>}
    </div>
    {missingQuery && <div className="ingredient-buy-actions">
      <Link className="button secondary ingredient-buy" onClick={onLeave} href={{pathname:"/compare",query:missingQuery}}>
        <ShoppingBasket size={15} /> Compare online packs <ArrowUpRight size={13} /></Link>
      <Link className="button secondary ingredient-buy ingredient-local" onClick={onLeave} href={{pathname:"/markets",query:missingQuery}}>
        <MapPin size={15} /> Find nearby kirana <ArrowUpRight size={13} /></Link>
    </div>}
  </div>;
}

function IngredientDetail({ data, onClose, onOpen }: {
  data: Ingredient; onClose: () => void; onOpen: (next: Selection) => void;
}) {
  return <Modal title={data.name} onClose={onClose} wide>
    <div className="canonical-intro">
      <FoodImage food={data} ingredient />
      <div><p>{data.pantry ? `${data.pantry} g in your pantry` : "Missing from pantry"}</p>
        {data.price && <p><strong>{cash(data.price.paise_per_kg)}/kg</strong> · {data.price.stale ? "Older estimate" : "Sample estimate"} for {data.price.city}<br />
          <small>{data.price.source} · {dateLabel(data.price.observed_on, { day: "numeric", month: "short", year: "numeric" })}</small></p>}
        <p>{data.known ? (data.allergens.length ? "Listed allergens · " + data.allergens.join(", ") : "No allergens listed in this record") : "Allergen information unavailable"}</p>
      </div>
    </div>
    <h3>Nutrition per 100 g</h3><IngredientFacts nutrients={data.nutrients} />
    {data.nutrients.protein != null && <p>{data.nutrients.protein} g protein per 100 g of this source food.</p>}
    <p className="muted">{data.nutrition_source}{data.nutrition_url && <> · <a href={data.nutrition_url} target="_blank" rel="noreferrer">USDA FoodData Central</a></>}</p>
    <PhotoCredit credit={data.image_credit} />
    <OnlinePacks pincode={data.pincode ?? ""} query={data.name.split(" (")[0]} />
    {!!data.recipes?.length && <><h3>Recipes with {data.name.toLowerCase()}</h3><ul className="work-rows">
      {data.recipes.map(meal => <li key={meal.id}><button className="text-button" onClick={() => onOpen({ type: "recipe", id: meal.id })}>{meal.name} <ArrowRight size={15} /></button></li>)}
    </ul></>}
  </Modal>;
}

function SourceDetail({ data, onClose, onSaved, media, cook, identity }: {
  data: SourceRecipe; onClose: () => void; onSaved: () => void; media: boolean; cook: boolean; identity: string;
}) {
  const [cooking, setCooking] = useState(cook && !!data.instructions.length);
  const [step,setStep] = useState<DishStep>(cook || media ? "method" : "overview");
  const router = useRouter();
  return <Modal title={data.name} onClose={onClose} wide variant="dish-dialog">
    <DishSteps step={step} onStep={setStep} />
    {step === "overview" && <><div className="canonical-intro">
      <FoodImage food={data} /><div>
        {data.description && <p>{data.description}</p>}
        <p>{[data.cuisine, data.category, data.minutes && `${data.minutes} min`, data.servings && `${data.servings} serving(s)`].filter(Boolean).join(" · ")}</p>
        <p>{data.source_url ? <a href={data.source_url} target="_blank" rel="noreferrer">{data.source} <ArrowUpRight size={13} /></a> : data.source}
          {data.observed_at && ` · ${data.stale ? "Cached" : "Retrieved"} ${dateLabel(data.observed_at)}`}</p>
        {data.source_license && <p className="muted">Sections adapted from Wikibooks contributors · <a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noreferrer">{data.source_license}</a></p>}
        <SaveRecipe recipe={data.id} initial={data.saved} onSaved={onSaved} />
      </div>
    </div>
    <p className="result-notice">Cost, nutrition and dietary suitability are unverified for this recipe. Check the recipe and ingredient labels before cooking.</p>
    <div className="dish-quick-actions"><FoodPriceLink name={data.name} onLeave={onClose} />
      <button type="button" className="button secondary" onClick={() => setStep("ingredients")}>Browse ingredients <ArrowRight size={16} /></button>
      <button type="button" className="button secondary" onClick={() => setStep("value")}>Cook vs order <ArrowRight size={16} /></button>
    </div></>}
    {step === "ingredients" && <><h3>Ingredients</h3>
    <VisualSearch scope="ingredients" label="Find a recipe ingredient" choices={data.ingredients.map(part => ({...part,id:part.id || part.name}))}
      onPick={item => {
        const part = data.ingredients.find(part => (part.id || part.name) === item.id);
        onClose();
        router.push(part?.id ? "/recipes?ingredient=" + encodeURIComponent(part.id) : "/compare?q=" + encodeURIComponent(item.name));
      }} />
    {data.ingredients.length ? <div className="ingredient-tiles">{data.ingredients.map((part, index) =>
      <RecipeIngredientCard key={index} part={part} servings={1} onLeave={onClose} />)}</div> : <p className="muted">Ingredient information is unavailable.</p>}
    </>}
    {step === "value" && <DishValue name={data.name} onLeave={onClose} cookCost={null} />}
    {step === "method" && <><h3>How to make it</h3>
    {cooking ? <CookingSteps steps={data.instructions} storageKey={identity + ":" + data.id} onDone={() => setCooking(false)} /> : data.instructions.length ?
      <><ol className="steps-list">{data.instructions.map((line, index) => <li key={index}>{line}</li>)}</ol>
        <button className="button secondary" onClick={() => setCooking(true)}>Start cooking mode</button></> : <p className="muted">{data.source_url ? "Open the linked recipe for the written method." : "Instructions are unavailable."}</p>}
    <RecipeVideos id={data.id} name={data.name} openInitially={media} /></>}
  </Modal>;
}

function RecipeEditor({ onClose, onCreated }: { onClose: () => void; onCreated: (id: string) => void }) {
  const [step, setStep] = useState(0);
  const [basic, setBasic] = useState({ name: "", description: "", minutes: "", servings: "1" });
  const [lines, setLines] = useState({ ingredients: "", instructions: "" });
  return <Modal title="Add your recipe" onClose={onClose}>
    <StepLine titles={["Recipe details", "Ingredients and steps"]} step={step} />
    {step === 0 ? <AsyncForm key="basic" action={async form => {
      setBasic({ name: String(form.get("name")).trim(), description: String(form.get("description")).trim(),
        minutes: String(form.get("minutes")), servings: String(form.get("servings")) });
      if (!String(form.get("name")).trim()) throw new Error("Enter a recipe name.");
      setStep(1);
    }}>{() => <>
      <label>Recipe name<input name="name" defaultValue={basic.name} maxLength={160} required /></label>
      <label>Description <small>Optional</small><textarea name="description" defaultValue={basic.description} maxLength={400} /></label>
      <div className="fields"><label>Minutes <small>Optional</small><input name="minutes" type="number" min={1} max={180} defaultValue={basic.minutes} /></label>
        <label>Servings<input name="servings" type="number" min={1} max={20} defaultValue={basic.servings} required /></label></div>
      <button className="button primary">Continue <ArrowRight size={17} /></button>
    </>}</AsyncForm> : <AsyncForm key="steps" action={async form => {
      const lines = (key: string) => String(form.get(key)).split("\n").map(line => line.trim()).filter(Boolean);
      const recipe = await api<SourceRecipe>("food/catalogue", "POST", {
        ...basic, servings: Number(basic.servings), minutes: basic.minutes ? Number(basic.minutes) : null,
        ingredients: lines("ingredients"), instructions: lines("instructions"),
      });
      onCreated(recipe.id);
    }}>{busy => <>
      <label>Ingredients and quantities <small>One per line</small><textarea name="ingredients" rows={4} maxLength={4000} defaultValue={lines.ingredients} required /></label>
      <label>Cooking steps <small>One per line</small><textarea name="instructions" rows={5} maxLength={8500} defaultValue={lines.instructions} required /></label>
      <div className="form-actions"><button type="button" className="button secondary" onClick={event => {
        const form = event.currentTarget.form;
        if (form) {
          const values = new FormData(form);
          setLines({ ingredients: String(values.get("ingredients")), instructions: String(values.get("instructions")) });
        }
        setStep(0);
      }} disabled={busy}><ArrowLeft size={16} /> Back</button>
        <button className="button primary" disabled={busy}>{busy ? "Saving…" : "Save to my recipes"}</button></div>
    </>}</AsyncForm>}
  </Modal>;
}

// Each category uses an actual local dish photograph; this remains usable offline.
const cuisineShelves = [
  ["","All cuisines","thali"], ["North India","North India","rajma-rice-bowl"],
  ["South India","South India","ven-pongal"], ["East India","East India","shorshe-machh"],
  ["Northeast India","Northeast India","eromba"], ["West India","West India","misal-pav"],
  ["Central India","Central India","thali"],
  ["Bengali","Bengali","shorshe-machh"], ["Karnataka","Karnataka","bisi-bele-bath"],
  ["Tamil Nadu","Tamil Nadu","ven-pongal"], ["Kerala","Kerala","appam"],
  ["Gujarati","Gujarati","khaman-dhokla"], ["Maharashtrian","Maharashtrian","misal-pav"],
  ["Punjabi","Punjabi","dal-makhani"], ["Telangana","Telangana","hyderabadi-biryani"],
] as const;

function CuisineShelf({ value, cuisines, onSelect }: { value:string; cuisines:string[]; onSelect:(value:string)=>void }) {
  const available = cuisineShelves.filter(([key]) => !key || cuisines.includes(key));
  return <section className={styles.cuisineSection} aria-label="Explore regional food">
    <div className={styles.shelfHeading}><h3>Explore by region</h3><span>Choose a region or cuisine · all regional labels in Filters</span></div>
    <div className={styles.cuisineShelf}>
      {available.map(([key,label,photo]) => <button key={key} type="button" aria-pressed={value === key}
        aria-label={"Browse " + label} className={styles.cuisineTile} onClick={() => onSelect(key)}>
        <span className={styles.cuisineImage}><FoodImage food={{name:label,image:"/food/" + photo + ".webp"}} /></span>
        <span className={styles.cuisineLabel}>{label}{value === key && <Check size={15} aria-hidden />}</span>
      </button>)}
    </div>
  </section>;
}

const pageSize = 12;
const panels = [["local", "Recipes"], ["ingredients", "Ingredients"], ["products", "Products"], ["saved", "Saved"]] as const;
function pageNumber(input: string | null) {
  const value = Number(input);
  return Number.isInteger(value) && value > 1 ? Math.min(value, 417) : 1;
}

function PageLinks({ page, total, href, label }: {page:number;total:number;href:(page:number)=>string;label:string}) {
  const last = Math.max(1,Math.ceil(total/pageSize));
  if (last === 1 && page === 1) return null;
  const visible = [...new Set([1,page-1,page,page+1,last])].filter(value => value >= 1 && value <= last).sort((a,b) => a-b);
  return <nav className="catalog-pagination" aria-label={label}>
    {page > 1 && <Link href={href(page-1)} aria-label="Previous page"><ArrowLeft size={17} /></Link>}
    {visible.map((number,index) => <span key={number}>
      {index > 0 && number-visible[index-1] > 1 && <span aria-hidden="true">…</span>}
      <Link href={href(number)} aria-label={"Page " + number} aria-current={number === page ? "page" : undefined}>{number}</Link>
    </span>)}
    {page < last && <Link href={href(page+1)} aria-label="Next page"><ArrowRight size={17} /></Link>}
  </nav>;
}

export function Discover(props: Props) {
  const params = useSearchParams();
  const ingredient = params.get("ingredient");
  const recipe = params.get("recipe");
  return <DiscoverView key={(ingredient || recipe || "") + params.get("media") + params.get("cook")} {...props}
    direct={ingredient ? {type:"ingredient",id:ingredient} : recipe ? {type:"recipe",id:recipe} : null}
    media={params.get("media") === "1"} cook={params.get("cook") === "1"} />;
}

function DiscoverView({ direct, media, cook, onMeal, identity }: Props & {
  direct: Selection | null; media: boolean; cook: boolean;
}) {
  const params = useSearchParams();
  const current = params.get("q") ?? "";
  const view = params.get("view");
  const panel: Panel = view === "ingredients" || view === "saved" || view === "products" ? view : "local";
  const diet = params.get("diet") ?? "";
  const equipment = params.get("equipment") ?? "";
  const rawMinutes = params.get("minutes") ?? "";
  const minutes = /^\d+$/.test(rawMinutes) && Number(rawMinutes) >= 1 && Number(rawMinutes) <= 180 ? rawMinutes : "";
  const cuisine = params.get("cuisine") ?? "";
  const page = pageNumber(params.get("page"));
  const externalPage = pageNumber(params.get("source_page"));
  const [cuisines, setCuisines] = useState<string[]>([]);
  const [refresh, setRefresh] = useState(0);
  const [editor, setEditor] = useState(false);
  const [localResult, setLocal] = useState<{key:string;value:Page<Recipe | Ingredient>}>();
  const [sourceResult, setRemote] = useState<{key:string;value:Page<Recipe>}>();
  const [failure, setError] = useState<{key:string;message:string}>();
  const [selection, setSelection] = useState(direct);
  const [detail, setDetail] = useState<Recipe | Ingredient | null>(null);
  const [detailError, setDetailError] = useState("");
  const controls = new URLSearchParams({ q: current.trim() });
  if (panel === "local") {
    if (diet) controls.set("diet", diet);
    if (equipment) controls.set("equipment", equipment);
    if (minutes) controls.set("minutes", minutes);
    if (cuisine) controls.set("cuisine", cuisine);
  }
  const search = controls.toString();
  const constrained = /₹|\b(?:under|below|vegan|vegetarian|eggetarian|kettle|stove|microwave|quick|tired)\b|\d+[- ]*min/i.test(current);
  const progressive = panel === "local" && page === 1 && current.trim().length >= 3 && !diet && !equipment && !minutes && !cuisine && !constrained;
  const localPath = `food/catalogue?${search}&scope=${panel}&offset=${(page-1)*pageSize}`;
  const sourcePath = `food/catalogue?${search}&scope=external&offset=${(externalPage-1)*pageSize}`;
  const localKey = refresh + ":" + localPath;
  const sourceKey = refresh + ":" + sourcePath;
  const local = localResult?.key === localKey ? localResult.value : null;
  const remote = progressive && sourceResult?.key === sourceKey ? sourceResult.value : null;
  const error = failure?.key === localKey ? failure.message : "";
  const externalPending = progressive && !remote;
  const select = (item: Selection) => {setDetail(null);setDetailError("");setSelection(item);};
  function url(changes: Record<string,string | number>, reset = false) {
    const next = new URLSearchParams(params);
    if (reset) {next.delete("page");next.delete("source_page");}
    next.delete("ingredient");next.delete("recipe");next.delete("media");next.delete("cook");
    for (const [name,value] of Object.entries(changes)) {
      if (value && value !== 1 && value !== "local") next.set(name,String(value));
      else next.delete(name);
    }
    return "/recipes" + (next.size ? "?" + next.toString() : "");
  }

  useEffect(() => {
    if (panel !== "local") return;
    const abort = new AbortController();
    api<string[]>("food/catalogue/cuisines","GET",undefined,abort.signal).then(setCuisines).catch(() => undefined);
    return () => abort.abort();
  }, [panel]);

  useEffect(() => {
    if (panel === "products") return;
    const abort = new AbortController();
    api<Page<Recipe | Ingredient>>(localPath,"GET",undefined,abort.signal)
      .then(value => setLocal({key:localKey,value}))
      .catch(error => {if (!abort.signal.aborted) setError({key:localKey,message:error.message});});
    return () => abort.abort();
  }, [localPath, localKey, panel]);

  useEffect(() => {
    if (!progressive) return;
    const abort = new AbortController();
    const timer = window.setTimeout(() => {
      api<Page<Recipe>>(sourcePath,"GET",undefined,abort.signal)
        .then(value => setRemote({key:sourceKey,value}))
        .catch(() => {if (!abort.signal.aborted) setRemote({key:sourceKey,value:{items:[],next_offset:null,total:0,state:"unavailable"}});});
    }, 280);
    return () => {window.clearTimeout(timer);abort.abort();};
  }, [sourcePath, sourceKey, progressive]);

  useEffect(() => {
    if (!selection) return;
    const abort = new AbortController();
    const prefix = selection.type === "ingredient" ? "ingredients/" : "";
    api<Recipe | Ingredient>("food/catalogue/" + prefix + encodeURIComponent(selection.id), "GET", undefined, abort.signal)
      .then(data => {
        if ("status" in data && data.status === "catalogued") {
          onMeal({ ...data, openMedia: media, openCooking: cook });
          setSelection(null);
        } else setDetail(data);
      })
      .catch(error => { if (!abort.signal.aborted) setDetailError(error.message); });
    return () => abort.abort();
  }, [selection, media, cook, onMeal]);

  const combined = Array.from(new Map([...(local?.items ?? []), ...(progressive && page === 1 ? remote?.items ?? [] : [])].map(row => [row.id,row])).values());
  const filter = (name:string, value:string) => window.history.pushState(null,"",url({[name]:value},true));
  const activeFilters = [diet, equipment, minutes, cuisine].filter(Boolean).length;
  const clearFilters = () => window.history.pushState(null,"",url({diet:"",equipment:"",minutes:"",cuisine:""},true));
  return <>
    <section className="surface discover-controls" aria-label="Food catalogue">
      <div className="discover-control-top">
        <div className="segmented" aria-label="Browse food">
          {panels.map(([value, label]) =>
            <Link key={value} href={url({view:value,diet:"",equipment:"",minutes:"",cuisine:""},true)} scroll={false} aria-current={panel === value ? "page" : undefined}>{value === "saved" && <Bookmark size={15} />} {label}</Link>)}
        </div>
        <button type="button" className="button secondary" onClick={() => setEditor(true)}><Plus size={17} /> Add recipe</button>
      </div>
      {panel !== "products" && <VisualSearch scope={panel === "local" ? "recipes" : panel}
        label={panel === "ingredients" ? "Search ingredients" : panel === "saved" ? "Search saved recipes" : "Search recipes"}
        value={current} filters={search}
        placeholder={panel === "ingredients" ? "Try paneer, coriander or tamatar" : "Try chicken biryani or 10-minute kettle meals"}
        onPick={item => select({type:panel === "ingredients" ? "ingredient" : "recipe",id:item.id})}
        onSearch={q => window.history.pushState(null,"",url({q},true))} />}
      {panel === "local" && <>
        <CuisineShelf value={cuisine} cuisines={cuisines} onSelect={value => filter("cuisine",value)} />
        <div className={styles.quickFilters} aria-label="Quick recipe filters">
          <button type="button" aria-pressed={minutes === "15"} onClick={() => filter("minutes",minutes === "15" ? "" : "15")}><Clock3 size={16} /> 15 min or less</button>
          <button type="button" aria-pressed={diet === "vegetarian"} onClick={() => filter("diet",diet === "vegetarian" ? "" : "vegetarian")}><Leaf size={16} /> Vegetarian</button>
          <button type="button" aria-pressed={diet === "omnivore"} onClick={() => filter("diet",diet === "omnivore" ? "" : "omnivore")}><Beef size={16} /> Non-vegetarian</button>
          <button type="button" aria-pressed={diet === "jain"} onClick={() => filter("diet",diet === "jain" ? "" : "jain")}><Leaf size={16} /> Jain</button>
          <button type="button" aria-pressed={diet === "vegan"} onClick={() => filter("diet",diet === "vegan" ? "" : "vegan")}><Leaf size={16} /> Vegan</button>
          {activeFilters > 0 && <button type="button" onClick={clearFilters}><SlidersHorizontal size={16} /> Reset</button>}
        </div>
      </>}
      {panel === "local" && diet === "jain" && <p className="muted">Jain recipes use vetted catalogue ingredients only; check preparation and packaged ingredients.</p>}
      {panel === "local" && <details className="catalog-filters"><summary><SlidersHorizontal size={16} /> Filters {activeFilters > 0 && <span className="filter-count">{activeFilters} active</span>}</summary>
        <div className="fields"><label>Diet<select value={diet} onChange={event => filter("diet",event.target.value)}>
          <option value="">Any diet</option>{Object.entries(diets).map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label>
          <label>Equipment<select value={equipment} onChange={event => filter("equipment",event.target.value)}>
            <option value="">Any tool</option>{Object.entries(tools).map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label>
          <label>Cuisine<select value={cuisine} onChange={event => filter("cuisine",event.target.value)}>
            <option value="">All cuisines</option>{cuisines.map(name => <option key={name}>{name}</option>)}</select></label>
          <label>Time limit (min)<select value={minutes} onChange={event => filter("minutes",event.target.value)}>
            <option value="">Any time</option>{[5,10,15,20,30,45,60,90,120,180,...(minutes && ![5,10,15,20,30,45,60,90,120,180].includes(Number(minutes)) ? [Number(minutes)] : [])].sort((a,b)=>a-b).map(time => <option key={time} value={time}>{time} min or less</option>)}</select></label>
        </div>{activeFilters > 0 && <button className="text-button filter-clear" type="button" onClick={clearFilters}>Clear filters</button>}</details>}
    </section>
    {panel === "products" && <DiscoverProducts initial={current} />}
    {panel !== "products" && <>
    {error && <div className="retry"><Alert>{error}</Alert><button className="button secondary" onClick={() => setRefresh(refresh + 1)}>Try again</button></div>}
    {local && local.total > 0 && <p className="catalog-count" role="status">{local.total} {panel === "ingredients" ? "ingredients" : "catalogue recipes"} · Page {page} of {Math.ceil(local.total/pageSize)}</p>}
    {combined.length > 0 && <div className="catalog-grid">{combined.map(row => "status" in row ?
      <RecipeCard key={row.id} meal={row} onOpen={() => row.status === "catalogued" ? onMeal({ ...row, openMedia: media, openCooking: cook }) : select({ type: "recipe", id: row.id })} /> :
      <article className="catalog-card" key={row.id}><button className="catalog-card-main" type="button"
        onClick={() => select({ type: "ingredient", id: row.id })}>
        <FoodImage food={row} ingredient />
        <span className="catalog-card-copy"><span className="catalog-title">{row.name} <ArrowUpRight size={18} /></span>
          <span className="catalog-facts">{row.pantry ? `${row.pantry} g in pantry` : row.nutrients.protein != null ? `${row.nutrients.protein} g protein / 100 g` : "Composition details available"}</span>
          <span className="catalog-price">{row.price ? `${cash(row.price.paise_per_kg)}/kg · ${row.price.stale ? "Older estimate" : "Estimate"}` : "Price unavailable"}</span>
        </span></button></article>)}</div>}
    {!error && ((!local && !combined.length) || externalPending) && <FoodSkeleton count={combined.length ? 2 : 3}
      label={combined.length ? "Looking for more recipes" : "Loading catalogue"} />}
    {local && !externalPending && !combined.length && !error && <div className="catalog-empty">
      <Blank title={panel === "saved" ? "No saved recipes found" : "No matches found"}>
        {panel === "saved" ? "Save a recipe from Discover to find it here." : "Try a dish name, an ingredient or a broader filter."}
      </Blank>{(current || activeFilters > 0) && <button type="button" className="button secondary" onClick={() => window.history.pushState(null,"",url({q:"",diet:"",equipment:"",minutes:"",cuisine:""},true))}>Clear search and filters</button>}
    </div>}
    {remote?.state === "unavailable" && <div className="provider-note" role="status">
      <p>Some recipes are temporarily unavailable. You can still browse the recipes shown here.</p>
      <button className="text-button" type="button" onClick={() => setRefresh(refresh + 1)}>Retry recipe sources</button>
    </div>}
    {!!local && <PageLinks page={page} total={local.total} href={next => url({page:next,source_page:1})} label="Catalogue pages" />}
    {progressive && page === 1 && !!remote && remote.total > pageSize && <PageLinks page={externalPage} total={remote.total}
      href={next => url({source_page:next})} label="Recipe source pages" />}
    </>}
    <Link className="text-button" href="/photo-credits" target="_blank">Photo credits <ArrowUpRight size={14} /></Link>
    {editor && <RecipeEditor onClose={() => setEditor(false)} onCreated={id => {
      setEditor(false); setRefresh(refresh + 1); select({ type: "recipe", id });
    }} />}
    {selection && (!detail || detailError) && <Modal title={detailError ? "Couldn’t open this item" : "Opening food details"} onClose={() => setSelection(null)}>
      {detailError ? <Alert>{detailError}</Alert> : <FoodSkeleton count={1} label="Loading food details" />}</Modal>}
    {selection && detail && ("status" in detail ?
      detail.status !== "catalogued" && <SourceDetail key={detail.id} data={detail} media={media} cook={cook} identity={identity} onClose={() => setSelection(null)} onSaved={() => setRefresh(refresh + 1)} /> :
      <IngredientDetail key={detail.id} data={detail} onClose={() => setSelection(null)} onOpen={select} />)}
  </>;
}
