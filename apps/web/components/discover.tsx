"use client";

import { Apple, ArrowLeft, ArrowRight, ArrowUpRight, Bean, Bookmark, Carrot, Clock3, CupSoda, Droplets, Egg, Fish, Milk, Plus, Search, SlidersHorizontal, Sprout, Utensils, Wheat } from "lucide-react";
import Image from "next/image";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Alert, AsyncForm, Blank, Modal, PhotoCredit } from "./common";
import { OnlinePacks, StepLine } from "./comparison";
import { api, cash, dateLabel, diets, tools, type ImageCredit, type Meal, type Nutrients } from "./data";
import { CookingSteps, RecipeVideos, SaveRecipe } from "./recipe-tools";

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
type Page<T> = { items: T[]; next_offset: number | null; state?: "ready" | "restricted" | "unavailable" };
type Panel = "local" | "saved" | "ingredients" | "products";
const DiscoverProducts = dynamic(() => import("./discover-products").then(module => module.DiscoverProducts));
type Selection = { type: "recipe" | "ingredient"; id: string };
type Props = { onMeal: (meal: Meal) => void; identity: string };

const foodIcons = { grains: Wheat, pulses: Bean, fruit: Apple, dairy: Milk, eggs: Egg, meat: Fish,
  oils: Droplets, spices: Sprout, vegetables: Carrot, drinks: CupSoda };

export function FoodImage({ food, ingredient = false }: {
  food: { name: string; image?: string | null; category?: string | null }; ingredient?: boolean;
}) {
  const [failed, setFailed] = useState<string | null>(null);
  const category = food.category as keyof typeof foodIcons;
  const Icon = ingredient ? (foodIcons[category] ?? Sprout) : Utensils;
  return <span className={"food-visual" + (ingredient ? " food-visual-ingredient" : "")}>
    {food.image && failed !== food.image ? <Image src={food.image} alt="" fill
      sizes={ingredient ? "(max-width: 580px) 45vw, 180px" : "(max-width: 580px) 94vw, (max-width: 960px) 43vw, 320px"}
      onError={() => setFailed(food.image ?? null)} /> :
      <span className="food-visual-icon" aria-hidden>{<Icon size={30} />}</span>}
  </span>;
}

export function RecipeCard({ meal, onOpen, children }: {
  meal: Recipe | Meal; onOpen: () => void; children?: React.ReactNode;
}) {
  const status = "status" in meal ? meal.status : "catalogued";
  return <article className="catalog-card">
    <div className="catalog-card-dish">
      <button className="catalog-card-main" type="button" onClick={onOpen} aria-label={"View " + meal.name}>
        <FoodImage food={meal} />
        <span className="catalog-title">{meal.name} <ArrowUpRight size={18} /></span>
      </button>
      <div className="catalog-card-copy">
        <span className="catalog-facts">
          {meal.minutes != null && <span><Clock3 size={15} /> {meal.minutes} min</span>}
          {meal.diet && <span>{diets[meal.diet]}</span>}
          {"cuisine" in meal && meal.cuisine && <span>{meal.cuisine}</span>}
          {status === "personal" && <span>My recipe</span>}
        </span>
        <span className="catalog-price">{meal.cost == null || meal.pricing === "stale" ? "Cost unverified" :
          <><strong>{cash(meal.cost)}</strong> estimated / serving</>}</span>
      </div>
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
  const enough = part.pantry !== undefined && part.grams != null && part.pantry >= part.grams * servings;
  return <div className="ingredient-card">
    <FoodImage food={part} ingredient />
    <div>
      {part.id ? <Link href={"/recipes?ingredient=" + part.id} onClick={onLeave} className="text-button">{part.name} <ArrowUpRight size={13} /></Link> :
        <strong>{part.name}</strong>}
      {amount && <small>{amount}</small>}
      {part.pantry !== undefined && <small>{enough ? "In your pantry" : part.pantry > 0 ? `${part.pantry} g in pantry` : "Missing from pantry"}</small>}
      {price != null && <small>{cash(price * servings)} est.{observed && " · " + dateLabel(observed)}</small>}
      {part.nutrients?.protein != null && <small>{part.nutrients.protein} g protein per 100 g</small>}
    </div>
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
  return <Modal title={data.name} onClose={onClose} wide>
    <div className="canonical-intro">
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
    <h3>Ingredients</h3>
    {data.ingredients.length ? <div className="ingredient-tiles">{data.ingredients.map((part, index) =>
      <RecipeIngredientCard key={index} part={part} servings={1} onLeave={onClose} />)}</div> : <p className="muted">Ingredient information is unavailable.</p>}
    <h3>How to make it</h3>
    {cooking ? <CookingSteps steps={data.instructions} storageKey={identity + ":" + data.id} onDone={() => setCooking(false)} /> : data.instructions.length ?
      <><ol className="steps-list">{data.instructions.map((line, index) => <li key={index}>{line}</li>)}</ol>
        <button className="button secondary" onClick={() => setCooking(true)}>Start cooking mode</button></> : <p className="muted">{data.source_url ? "Open the linked recipe for the written method." : "Instructions are unavailable."}</p>}
    <RecipeVideos id={data.id} name={data.name} openInitially={media} />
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

export function Discover(props: Props) {
  const params = useSearchParams();
  return <DiscoverView key={params.toString()} {...props}
    initial={params.get("q") ?? ""} initialPanel={params.get("view") === "saved" ? "saved" : params.get("view") === "products" ? "products" : "local"}
    direct={params.get("ingredient") ? { type: "ingredient", id: params.get("ingredient")! } :
      params.get("recipe") ? { type: "recipe", id: params.get("recipe")! } : null}
    media={params.get("media") === "1"} cook={params.get("cook") === "1"} />;
}

function DiscoverView({ initial, initialPanel, direct, media, cook, onMeal, identity }: Props & {
  initial: string; initialPanel: Panel; direct: Selection | null; media: boolean; cook: boolean;
}) {
  const [query, setQuery] = useState(initial);
  const [panel, setPanel] = useState<Panel>(initialPanel);
  const [diet, setDiet] = useState("");
  const [equipment, setEquipment] = useState("");
  const [minutes, setMinutes] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [editor, setEditor] = useState(false);
  const [local, setLocal] = useState<Page<Recipe | Ingredient> | null>(null);
  const [remote, setRemote] = useState<Page<Recipe> | null>(null);
  const [error, setError] = useState("");
  const [externalPending, setExternalPending] = useState(false);
  const [loading, setLoading] = useState(false);
  const [selection, setSelection] = useState(direct);
  const [detail, setDetail] = useState<Recipe | Ingredient | null>(null);
  const [detailError, setDetailError] = useState("");
  const mountedSearch = useRef<AbortController | null>(null);
  const controls = new URLSearchParams({ q: query.trim() });
  if (panel === "local") {
    if (diet) controls.set("diet", diet);
    if (equipment) controls.set("equipment", equipment);
    if (minutes) controls.set("minutes", minutes);
  }
  const search = controls.toString();
  const constrained = /₹|\b(?:under|below|vegan|vegetarian|eggetarian|kettle|stove|microwave|quick|tired)\b|\d+[- ]*min/i.test(query);
  const progressive = panel === "local" && query.trim().length >= 3 && !diet && !equipment && !minutes && !constrained;
  const select = (item: Selection) => { setDetail(null); setDetailError(""); setSelection(item); };

  useEffect(() => {
    if (panel === "products") return;
    const abort = new AbortController();
    mountedSearch.current = abort;
    const timer = window.setTimeout(() => {
      setLocal(null); setRemote(null); setError(""); setExternalPending(progressive);
      api<Page<Recipe | Ingredient>>(`food/catalogue?${search}&scope=${panel}`, "GET", undefined, abort.signal)
        .then(setLocal).catch(error => { if (!abort.signal.aborted) setError(error.message); });
    }, 150);
    const network = progressive ? window.setTimeout(() => {
      api<Page<Recipe>>(`food/catalogue?${search}&scope=external`, "GET", undefined, abort.signal)
        .then(setRemote).catch(() => { if (!abort.signal.aborted) setRemote({ items: [], next_offset: null, state: "unavailable" }); })
        .finally(() => { if (!abort.signal.aborted) setExternalPending(false); });
    }, 430) : 0;
    return () => { window.clearTimeout(timer); window.clearTimeout(network); abort.abort(); };
  }, [search, panel, progressive, refresh]);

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

  async function loadMore() {
    const abort = mountedSearch.current;
    if (!abort) return;
    setLoading(true);
    try {
      if (local?.next_offset != null) {
        const next = await api<Page<Recipe | Ingredient>>(`food/catalogue?${search}&scope=${panel}&offset=${local.next_offset}`, "GET", undefined, abort.signal);
        setLocal({ ...next, items: [...local.items, ...next.items] });
      } else if (remote?.next_offset != null) {
        const next = await api<Page<Recipe>>(`food/catalogue?${search}&scope=external&offset=${remote.next_offset}`, "GET", undefined, abort.signal);
        setRemote({ ...next, items: [...remote.items, ...next.items] });
      }
    } catch (error) {
      if (!abort.signal.aborted) setError(error instanceof Error ? error.message : "Could not load more food.");
    } finally { setLoading(false); }
  }
  const combined = Array.from(new Map([...(local?.items ?? []), ...(remote?.items ?? [])].map(row => [row.id, row])).values());
  return <>
    <section className="surface discover-controls" aria-label="Food catalogue">
      <div className="discover-control-top">
        <div className="segmented" aria-label="Browse food">
          {([["local", "Recipes"], ["ingredients", "Ingredients"], ["products", "Products"], ["saved", "Saved"]] as const).map(([value, label]) =>
            <button key={value} type="button" aria-pressed={panel === value} onClick={() => setPanel(value)}>{value === "saved" && <Bookmark size={15} />} {label}</button>)}
        </div>
        <button type="button" className="button secondary" onClick={() => setEditor(true)}><Plus size={17} /> Add recipe</button>
      </div>
      {panel !== "products" && <label className="search discover-search"><Search size={21} /><span className="sr-only">Search {panel === "ingredients" ? "ingredients" : "recipes"}</span>
        <input type="search" maxLength={100} value={query} onChange={event => setQuery(event.target.value)}
          placeholder={panel === "ingredients" ? "Search ingredients" : "Try chicken biryani or 10-minute kettle meals"} /></label>}
      {panel === "local" && <details className="catalog-filters"><summary><SlidersHorizontal size={16} /> Filters</summary>
        <div className="fields"><label>Diet<select value={diet} onChange={event => setDiet(event.target.value)}>
          <option value="">Any diet</option>{Object.entries(diets).filter(([id]) => id !== "omnivore").map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label>
          <label>Equipment<select value={equipment} onChange={event => setEquipment(event.target.value)}>
            <option value="">Any tool</option>{Object.entries(tools).map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label>
          <label>Time limit (min)<input type="number" min={1} max={180} value={minutes} onChange={event => setMinutes(event.target.value)} /></label>
        </div></details>}
    </section>
    {panel === "products" && <DiscoverProducts initial={query} />}
    {panel !== "products" && <>
    {error && <div className="retry"><Alert>{error}</Alert><button className="button secondary" onClick={() => setRefresh(refresh + 1)}>Try again</button></div>}
    {combined.length > 0 && <div className="catalog-grid">{combined.map(row => "status" in row ?
      <RecipeCard key={row.id} meal={row} onOpen={() => select({ type: "recipe", id: row.id })} /> :
      <article className="catalog-card" key={row.id}><button className="catalog-card-main" type="button"
        onClick={() => select({ type: "ingredient", id: row.id })}>
        <FoodImage food={row} ingredient />
        <span className="catalog-card-copy"><span className="catalog-title">{row.name} <ArrowUpRight size={18} /></span>
          <span className="catalog-facts">{row.pantry ? `${row.pantry} g in pantry` : row.nutrients.protein != null ? `${row.nutrients.protein} g protein / 100 g` : "Composition details available"}</span>
          <span className="catalog-price">{row.price ? `${cash(row.price.paise_per_kg)}/kg · ${row.price.stale ? "Older estimate" : "Estimate"}` : "Price unavailable"}</span>
        </span></button></article>)}</div>}
    {!error && ((!local && !combined.length) || externalPending) && <FoodSkeleton count={combined.length ? 2 : 3}
      label={combined.length ? "Looking for more recipes" : "Loading catalogue"} />}
    {local && !externalPending && !combined.length && !error && <Blank title={panel === "saved" ? "No saved recipes found" : "No matches found"}>
      {panel === "saved" ? "Save a recipe from Discover to find it here." : "Try a dish name, an ingredient or a broader filter."}</Blank>}
    {remote?.state === "unavailable" && <div className="provider-note" role="status">
      <p>Some recipes are temporarily unavailable. You can still browse the recipes shown here.</p>
      <button className="text-button" type="button" onClick={() => setRefresh(refresh + 1)}>Retry recipe sources</button>
    </div>}
    {(local?.next_offset != null || remote?.next_offset != null) && <button className="button secondary more-food" disabled={loading} onClick={() => void loadMore()}>
      {loading ? "Loading…" : "Load more"}</button>}
    </>}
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
