"use client";

import { ArrowLeft, ArrowRight, Bell, CalendarDays, Check, Clock3, PackageOpen, Plus, ScanLine, ShoppingBasket, Scale, Wallet, Zap, Utensils, Droplets, Pencil, Trash2, AlarmClock, BellRing } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Alert, AsyncForm, Blank } from "./common";
import { StepLine } from "./comparison";
import { VisualChoice } from "./visual-choice";
import { FoodSkeleton } from "./discover";
import { FoodImage } from "./food-image";
import { VisualSearch } from "./visual-search";
import { CalendarRow, PlanDraft, type CalendarMeal } from "./plan-draft";
import { dadiCue } from "./dadi-settings";
import { api, dateLabel, indiaToday, type Meal, type Budgets } from "./data";
import { navPaths, type Context, type IngredientChoice, type Notice, type Pantry, type Reminder } from "./phase3-data";

export function KitchenNav() {
  return <nav className="kitchen-nav" aria-label="Kitchen tools">
    <Link href="/pantry"><PackageOpen size={17} /> Pantry</Link>
    <Link href="/plan"><CalendarDays size={17} /> Meal plan</Link>
    <Link href="/reminders"><Bell size={17} /> Reminders</Link>
  </nav>;
}

export function ContextSettings({ notices = false, onSaved }: { notices?: boolean; onSaved?: () => void }) {
  const [context, setContext] = useState<Context | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [message, setMessage] = useState("");
  useEffect(() => {
    const stop = new AbortController();
    api<Context>("food/context", "GET", undefined, stop.signal).then(row => {setContext(row);setError("");})
      .catch(failure => {if (!stop.signal.aborted) setError(failure.message);});
    return () => stop.abort();
  }, [attempt]);
  return <section className="surface context-settings"><h2>{notices ? "Delivery preferences" : "Local food preferences"}</h2>
    {error ? <><Alert>{error}</Alert><button className="button secondary" onClick={() => setAttempt(attempt + 1)}>Try again</button></> :
      !context ? <p role="status">Loading preferences…</p> :
      <AsyncForm action={async form => {
        const updated = notices ? {...context,timezone:String(form.get("timezone")).trim(),
          quiet_start:String(form.get("start")),quiet_end:String(form.get("end")),notifications:form.has("notifications")} :
          {...context,area:String(form.get("area")).trim(),pincode:String(form.get("pincode")).trim(),
            preference:form.get("preference") as Context["preference"]};
        setContext(await api<Context>("food/context","PUT",updated));setMessage("Preferences saved.");window.dispatchEvent(new Event("cravo-location"));onSaved?.();
      }}>{busy => <>
        {notices ? <>
          <label>Time zone<input name="timezone" defaultValue={context.timezone} maxLength={60} required
            placeholder="Asia/Kolkata" /><small>Use a time zone name such as Asia/Kolkata.</small></label>
          <div className="fields"><label>Quiet hours begin<input type="time" name="start" defaultValue={context.quiet_start} required /></label>
            <label>Quiet hours end<input type="time" name="end" defaultValue={context.quiet_end} required /></label></div>
          <label className="toggle-row"><input type="checkbox" name="notifications" defaultChecked={context.notifications} /> Enable in-app reminders and budget alerts</label>
        </> : <>
          <div className="fields">
            <label>Area or neighbourhood<input name="area" defaultValue={context.area} maxLength={80} placeholder="Optional" /></label>
            <label>Pincode<input name="pincode" inputMode="numeric" pattern="[1-9][0-9]{5}" maxLength={6} defaultValue={context.pincode} placeholder="Optional" /></label>
          </div>
          <VisualChoice legend="When comparing meals, prioritize" name="preference" selected={context.preference} options={[
            {value:"balanced",label:"Balance cost and time",icon:Scale},{value:"low-cost",label:"Lower checkout cost",icon:Wallet},{value:"convenience",label:"Convenience and speed",icon:Zap}
          ]} />
        </>}
        <button className="button primary" disabled={busy}><Check size={16} />{busy ? "Saving…" : notices ? "Save preferences" : "Save location preferences"}</button>
        {message && <p role="status">{message}</p>}
      </>}</AsyncForm>}
  </section>;
}

type Batch = {
  id: number; name: string; quantity: number; unit: "g" | "ml" | "each"; ingredient_id?: string;
  category: string; image?: string | null; expires_on: string | null; expired: boolean; purchased_on: string | null;
};
type Movement = { id: number; name: string; delta: number; unit: string; action: string; meal_log_id: number | null; reversed: boolean; created_at: string };

export function PantryPage() {
  const [legacy, setLegacy] = useState<Pantry[]>([]);
  const [batches, setBatches] = useState<Batch[]>([]);
  const [moves, setMoves] = useState<Movement[]>();
  const [editing, setEditing] = useState("");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("");
  const [state, setState] = useState({ loading: true, error: "" });
  const [revision, setRevision] = useState(0);
  const [message, setMessage] = useState("");
  useEffect(() => {
    const stop = new AbortController();
    Promise.all([
      api<Pantry[]>("food/pantry", "GET", undefined, stop.signal),
      api<Batch[]>("food/inventory", "GET", undefined, stop.signal),
    ]).then(([previous, additions]) => { setLegacy(previous); setBatches(additions); setState({ loading: false, error: "" }); })
      .catch(error => { if (!stop.signal.aborted) setState({ loading: false, error: error.message }); });
    return () => stop.abort();
  }, [revision]);
  const all = [
    ...batches.map(row => ({ ...row, key: "batch-" + row.id, endpoint: "food/inventory/" + row.id })),
    ...legacy.map(row => ({ ...row, key: "legacy-" + row.id, endpoint: "food/pantry/" + row.id,
      quantity: row.grams, unit: "g", purchased_on: null })),
  ];
  const groups = Array.from(new Set(all.map(row => row.category || "other")));
  const visible = all.filter(row => row.name.toLowerCase().includes(search.trim().toLowerCase()) &&
    (!filter || (row.category || "other") === filter));
  function updated(message: string) {
    setEditing(""); setMessage(message); setRevision(value => value + 1); setMoves(undefined);
  }
  return <div className="phase3-page">
    <section className="pantry-hero">
      <div><h2>What’s in your kitchen?</h2><p>Track what you have and use it for your next meal.</p>
        <div className="form-actions">
          <Link href="/pantry/import" className="button sunny"><ScanLine size={18} /> Add groceries</Link>
          <Link href="/today?q=What%20can%20I%20cook%20without%20spending%20anything%3F" className="pantry-hero-link">Find pantry meals <ArrowRight size={17} /></Link>
        </div></div>
      <div className="pantry-hero-photo"><FoodImage food={{ name: "Kitchen ingredients", image: "/food/lemon-chana-chaat.webp" }} /></div>
    </section>
    <KitchenNav />
    <section className="surface pantry-list"><div className="section-heading"><h2>Your pantry</h2>
      <VisualSearch scope="ingredients" label="Search pantry" value={search}
        choices={all.map(row => ({...row,id:row.key}))} onSearch={setSearch} /></div>
      {groups.length > 1 && <div className="pantry-filters" aria-label="Pantry categories">
        <button className="chip" type="button" aria-pressed={!filter} onClick={() => setFilter("")}>All</button>
        {groups.map(group => <button type="button" className="chip" key={group} aria-pressed={filter === group}
          onClick={() => setFilter(group)}>{group}</button>)}
      </div>}
      {message && <p role="status" className="muted">{message}</p>}
      {state.error ? <><Alert>{state.error}</Alert><button className="button secondary" onClick={() => setRevision(value => value + 1)}>Try again</button></> :
        state.loading ? <FoodSkeleton count={2} label="Loading pantry" /> :
        !visible.length ? <Blank title={all.length ? "No matching foods" : "Your pantry is empty"}>Add a few groceries to start finding meals from your kitchen.</Blank> :
        <ul className="stock-rows">{visible.map(row => <li key={row.key}><div className="stock-row">
          <FoodImage food={row} ingredient />
          <div><strong>{row.name}</strong><small>{row.purchased_on && `Bought ${dateLabel(row.purchased_on)} · `}
            {row.expired ? "Expired " + dateLabel(row.expires_on!) : row.expires_on ? "Expires " + dateLabel(row.expires_on) : "No expiry recorded"}</small></div>
          <strong>{row.quantity} {row.unit}</strong>
          <button className="text-button" onClick={() => setEditing(editing === row.key ? "" : row.key)} aria-label={"Edit " + row.name}>Edit</button>
        </div>
        {editing === row.key && <AsyncForm action={async form => {
          const quantity = Number(form.get("quantity"));
          const expires_on = form.get("expiry") || null;
          if (row.key.startsWith("legacy-")) {
            if (!quantity) await api(row.endpoint, "DELETE");
            else await api(row.endpoint, "PUT", { grams: quantity, expires_on });
          } else await api(row.endpoint, "PUT", { quantity, expires_on });
          updated(quantity ? "Pantry updated." : "Batch removed from usable stock.");
        }}>{busy => <><div className="fields"><label>Quantity ({row.unit})<input name="quantity" type="number" min={0} max={row.key.startsWith("legacy") ? 50000 : 100000}
          defaultValue={row.quantity} required /></label><label>Expiry date<input name="expiry" type="date" defaultValue={row.expires_on ?? ""} /></label></div>
          <button className="button primary" disabled={busy}>Save quantity</button></>}</AsyncForm>}
        </li>)}</ul>}
    </section>
    <details className="surface inventory-history" onToggle={event => {
      if (event.currentTarget.open && !moves) void api<Movement[]>("food/inventory/movements").then(setMoves).catch(() => setMessage("Could not open inventory history."));
    }}><summary>Inventory history</summary>
      {moves && !moves.length && <p className="muted">Changes will appear here after an import or cooking log.</p>}
      {!!moves?.length && <ul className="work-rows">{moves.map(row => <li key={row.id}><span><strong>{row.name}</strong>
        <small>{row.action} · {dateLabel(row.created_at)}{row.reversed && " · restored"}</small></span>
        <span>{row.delta > 0 && "+"}{row.delta} {row.unit}</span>
        {row.action === "cook" && !row.reversed && row.meal_log_id && <AsyncForm action={async () => {
          await api("food/inventory/meals/" + row.meal_log_id + "/restore", "POST");
          updated("Ingredients restored. Your meal log and spending are unchanged.");
          setMoves(await api<Movement[]>("food/inventory/movements"));
        }}>{busy => <button className="text-button" disabled={busy}>Restore meal stock</button>}</AsyncForm>}
      </li>)}</ul>}
    </details>
  </div>;
}

type Plan = { start:string;end:string;meals:CalendarMeal[];
  shopping:{id:string;name:string;grams:number;missing:number}[] };
type RecipeOption = Pick<Meal,"id"|"name"|"image"> & {search:string};

function DatePlus(day: string, offset: number) {
  const value = new Date(day + "T12:00:00Z");
  value.setUTCDate(value.getUTCDate() + offset);
  return value.toISOString().slice(0,10);
}

export function PlanPage() {
  const query = useSearchParams();
  const [start, setStart] = useState(() => query.get("when") ?? indiaToday());
  const [days, setDays] = useState(7);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [budgets, setBudgets] = useState<Budgets | null>(null);
  const [meals, setMeals] = useState<RecipeOption[]>([]);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const [message, setMessage] = useState("");
  useEffect(() => {
    const stop = new AbortController();
    Promise.all([api<Plan>("food/plan?start="+start+"&days="+days,"GET",undefined,stop.signal),api<RecipeOption[]>("recipes?picker=1","GET",undefined,stop.signal),api<Budgets>("budgets","GET",undefined,stop.signal)])
      .then(([schedule,catalog,accountBudgets])=>{setPlan(schedule);setMeals(catalog);setBudgets(accountBudgets);setError("");})
      .catch(failure=>{if(!stop.signal.aborted)setError(failure.message);});
    return () => stop.abort();
  }, [start,days,revision]);
  function changed(note: string) { setMessage(note); setRevision(value => value + 1); }
  const budget = budgets?.periods.find(row => row.starts <= start && row.ends >= start) ?? null;
  return <div className="phase3-page"><KitchenNav />
    {budgets && <PlanDraft key={start + ":" + budget?.id} start={start} budget={budget} onSaved={end => {
      setDays(Math.max(1, Math.round((Date.parse(end) - Date.parse(start)) / 86_400_000) + 1));
      changed("Meal plan saved.");
      dadiCue("Your meal plan is ready. Its shopping list shows what’s missing from the pantry.", "approve");
    }} />}
    <section className="surface">
      <div className="section-heading"><h2>Add to your week</h2><label><span className="sr-only">Week begins on</span><input type="date"
        value={start} aria-label="Week begins on" onChange={event=>{if(event.target.value)setStart(event.target.value);}} /></label></div>
      <PlanEditor key={start + ":" + (query.get("recipe") ?? "")} start={start} recipes={meals}
        initial={query.get("recipe") ?? ""} slot={query.get("slot") ?? "dinner"} onSaved={() => {
          setMessage("Meal saved to your plan."); setRevision(value => value + 1);
          dadiCue("That meal is on your plan.", "approve");
        }} />
      {message && <p role="status">{message}</p>}
    </section>
    {error ? <><Alert>{error}</Alert><button className="button secondary" onClick={()=>setRevision(value=>value+1)}>Try again</button></> :
      !plan ? <p role="status">Loading meal plan…</p> : <div className="analytics-grid">
      <section className="surface"><h2><CalendarDays size={19} />{dateLabel(plan.start)} – {dateLabel(plan.end)}</h2>
        {plan.meals.length > 0 && <div className="form-actions">
          <a className="button secondary" href={`/api/food/planning/calendar.ics?start=${plan.start}&days=${days}`} download="cravo-meal-plan.ics"><CalendarDays size={16} /> Download calendar reminders</a>
          <a className="text-button" href="https://support.google.com/calendar/answer/37118?hl=en" target="_blank" rel="noreferrer">How to import in Google Calendar</a>
          <small className="muted">8 AM breakfast · 1 PM lunch · 8 PM dinner (IST), includes 15-minute reminder alarms. Check your calendar app’s notification settings after import. Nothing is added automatically.</small>
        </div>}
        {!plan.meals.length ? <Blank title="Your week is open" /> :
          <div className="plan-days">{Array.from(new Set(plan.meals.map(meal => meal.day))).map(day => <section key={day} className="plan-day">
            <h3>{dateLabel(day, { weekday: "long", day: "numeric", month: "short" })}</h3>
            <ul>{plan.meals.filter(row => row.day === day).sort((a,b) => ["breakfast","lunch","dinner"].indexOf(a.slot) - ["breakfast","lunch","dinner"].indexOf(b.slot)).map(row =>
              <CalendarRow key={row.day + row.slot} meal={row} onSaved={changed} />)}</ul>
          </section>)}</div>}

      </section>
      <section className="surface"><h2><ShoppingBasket size={19} />Shopping list</h2>
        <p className="muted">Quantities aggregate across the week and account for the date each pantry item expires.</p>
        {!plan.shopping.some(row=>row.missing) ? <Blank title="Nothing on your list yet" /> :
          <ul className="work-rows">{plan.shopping.filter(row=>row.missing).map(row=><li key={row.id}><Link href={"/recipes?ingredient=" + row.id}><strong>{row.name}</strong></Link><span>{row.missing} g</span>
            <Link className="text-button" href={{pathname:"/compare",query:{q:row.name.split(" (")[0],required_g:Math.ceil(row.missing)}}}>Compare packs <ArrowRight size={15} /></Link></li>)}</ul>}
      </section></div>}
  </div>;
}

function PlanEditor({ start, recipes, initial, slot, onSaved }: {
  start: string; recipes: RecipeOption[]; initial: string; slot: string; onSaved: () => void;
}) {
  const [recipe, setRecipe] = useState(initial);
  const [draft, setDraft] = useState({ day: start, slot, servings: "1" });
  const [step, setStep] = useState(0);
  const dayInput = useRef<HTMLInputElement>(null);
  useEffect(() => { if (step === 1) dayInput.current?.focus(); }, [step]);
  return <><StepLine titles={["Choose a dish", "Schedule it"]} step={step} />
    {step === 0 ? <AsyncForm key="dish" action={async () => setStep(1)}>{() => <>
      <VisualSearch scope="recipes" label="Find a recipe" value={recipes.find(meal => meal.id === recipe)?.name}
        choices={recipes} onPick={meal => setRecipe(meal.id)} />
      {recipe && <p role="status">Selected · {recipes.find(meal => meal.id === recipe)?.name}</p>}
      <button className="button primary" disabled={!recipe}>Continue to schedule <ArrowRight size={17} /></button>
    </>}</AsyncForm> : <AsyncForm key="schedule" action={async () => {
      await api("food/plan/" + draft.day + "/" + draft.slot, "PUT", { recipe_id: recipe, servings: Number(draft.servings) });
      setStep(0); onSaved();
    }}>{busy => <>
      <p><strong>{recipes.find(meal => meal.id === recipe)?.name}</strong></p>
      <div className="fields kitchen-fields">
        <label>Day<input ref={dayInput} name="day" type="date" min={start} max={DatePlus(start, 6)} value={draft.day} required
          onChange={event => setDraft({ ...draft, day: event.target.value })} /></label>
        <label>Meal<select name="slot" value={draft.slot} onChange={event => setDraft({ ...draft, slot: event.target.value })}>
          <option value="breakfast">Breakfast</option><option value="lunch">Lunch</option><option value="dinner">Dinner</option>
        </select></label>
        <label>Servings<input name="servings" type="number" required min={1} max={10} value={draft.servings}
          onChange={event => setDraft({ ...draft, servings: event.target.value })} /></label>
      </div>
      <div className="form-actions">
        <button className="button secondary" type="button" disabled={busy} onClick={() => setStep(0)}><ArrowLeft size={17} /> Back</button>
        <button className="button primary" disabled={busy}>{busy ? "Saving…" : "Save planned meal"}</button>
      </div>
    </>}</AsyncForm>}
  </>;
}

function ReminderEditor({ item, onSaved }: {item?:Reminder;onSaved:()=>void}) {
  const query = useSearchParams();
  const [category, setCategory] = useState(item?.category ?? "meal");
  return <AsyncForm action={async form => {
    await api(item ? "food/reminders/"+item.id : "food/reminders",item ? "PUT" : "POST",{
      label:form.get("label"),time:form.get("time"),category:form.get("category"),enabled:form.has("enabled"),
    });onSaved();
  }}>{busy => <>
    <div className="fields kitchen-fields">
      <label>Reminder name<input name="label" maxLength={80} defaultValue={item?.label ?? ""} placeholder="Make dinner" required /></label>
      <label>Local time<input name="time" type="time" defaultValue={item?.time ?? query.get("time") ?? "19:00"} required /></label>
    </div>
    <VisualChoice legend="Reminder type" name="category" selected={category} onChange={value=>setCategory(value as Reminder["category"])} options={[
      {value:"meal",label:"Meal",icon:Utensils},{value:"budget",label:"Budget review",icon:Wallet},
      {value:"hydration",label:"Hydration",icon:Droplets},{value:"planning",label:"Plan meals",icon:CalendarDays},
      {value:"weekly-budget",label:"Weekly summary",icon:Scale},
    ]} />
    <div className="reminder-schedule-preview"><Clock3 size={16} /> {category === "weekly-budget" ? "Repeats on Sundays" : "Repeats daily"}</div>
    <label className="toggle-row"><input name="enabled" type="checkbox" defaultChecked={item?.enabled ?? true} /> Reminder enabled</label>
    <button className="button primary" disabled={busy}><Bell size={16} />{busy ? "Saving…" : item ? "Save reminder changes" : "Confirm reminder"}</button>
  </>}</AsyncForm>;
}

export function ReminderPage() {
  const [items,setItems]=useState<Reminder[]>([]);
  const [notices,setNotices]=useState<Notice[]>([]);
  const [edit,setEdit]=useState<Reminder>();
  const [revision,setRevision]=useState(0);
  const [error,setError]=useState("");
  const [message,setMessage]=useState("");
  useEffect(()=>{
    const stop = new AbortController();
    Promise.all([api<Reminder[]>("food/reminders","GET",undefined,stop.signal),api<{notices:Notice[]}>("food/notices/refresh","POST",undefined,stop.signal)])
      .then(([rows,events])=>{setItems(rows);setNotices(events.notices);setError("");})
      .catch(failure=>{if(!stop.signal.aborted)setError(failure.message);});
    return ()=>stop.abort();
  },[revision]);
  async function permission() {
    if (!("Notification" in window) || !window.isSecureContext) {
      setMessage("Browser notifications are unavailable here. In-app reminders still work.");return;
    }
    try {
      const value=await Notification.requestPermission();
      setMessage(value==="granted"?"Browser reminders enabled while Cravo is open.":
        "Browser notifications are off. You can still read reminders here.");
    } catch { setMessage("Your browser could not open its notification settings."); }
  }
  return <div className="phase3-page reminder-page"><KitchenNav />
    {error && <><Alert>{error}</Alert><button className="button secondary" onClick={()=>setRevision(value=>value+1)}>Try again</button></>}
    <div className="reminder-overview"><div><span className="reminder-glyph"><BellRing size={28} /></span><div><h2>Make space for your routine</h2><p>{items.filter(item=>item.enabled).length} active · {items.filter(item=>!item.enabled).length} paused</p></div></div>
      <button className="button secondary" onClick={()=>void permission()}><Bell size={17} /> Enable browser alerts</button></div>
    <div className="reminder-layout">
    <section id="reminder-editor" className="surface"><div className="section-heading"><h2>{edit ? "Edit reminder" : "Add a daily reminder"}</h2>
      {edit && <button className="text-button" onClick={()=>setEdit(undefined)}>Cancel editing</button>}</div>
      <ReminderEditor key={(edit?.id ?? "new")+":"+revision} item={edit} onSaved={()=>{setEdit(undefined);setRevision(value=>value+1);setMessage("Reminder saved.");}} />
    </section>
    <section className="surface"><div className="section-heading"><h2>Scheduled reminders</h2>
      <span className="chip">{items.length} reminders</span></div>
      {message && <p role="status" className="muted">{message}</p>}
      <p className="muted">Browser alerts work while Cravo is open.</p>
      {!items.length ? <Blank title="No daily reminders yet" />:
        <ul className="reminder-cards">{items.map(item=>{
          const Icon=item.category==="meal"?Utensils:item.category==="hydration"?Droplets:item.category==="planning"?CalendarDays:Wallet;
          const snoozed=!!item.snooze_until && new Date(item.snooze_until)>new Date();
          return <li key={item.id} className="reminder-card">
            <span className="reminder-card-icon"><Icon size={24} /></span><div className="reminder-card-copy"><strong>{item.label}</strong>
              <span>{item.time} · {item.category==="weekly-budget"?"Sundays":"Daily"}</span>
              <small className={item.enabled?"reminder-active":"reminder-paused"}>{snoozed?"Snoozed":item.enabled?"Active":"Paused"}</small></div>
            <div className="reminder-card-actions">
              <button className="icon-button" onClick={()=>{setEdit(item);document.getElementById("reminder-editor")?.scrollIntoView({block:"nearest"});}} aria-label={"Edit "+item.label} title="Edit reminder"><Pencil size={17}/></button>
              <AsyncForm action={async()=>{await api("food/reminders/"+item.id+"/snooze","POST");setRevision(value=>value+1);setMessage("Snoozed for 30 minutes.");}}>
                {busy=><button className="icon-button" disabled={busy || !item.enabled} title="Snooze 30 minutes" aria-label={"Snooze "+item.label}><AlarmClock size={17}/></button>}</AsyncForm>
              <AsyncForm action={async()=>{await api("food/reminders/"+item.id,"DELETE");setRevision(value=>value+1);setMessage("Reminder removed.");}}>
                {busy=><button className="icon-button danger" disabled={busy} aria-label={"Remove "+item.label} title="Remove reminder"><Trash2 size={17}/></button>}</AsyncForm>
            </div>
          </li>;
        })}</ul>}
    </section></div>
    <ContextSettings notices onSaved={()=>setRevision(value=>value+1)} />
    <section className="surface"><h2>Notification history</h2>
      {!notices.length ? <Blank title="You’re up to date" />:<ul className="work-rows">{notices.map(event=><li key={event.key}>
        <Link href={navPaths.has(event.path)?event.path:"/today"}><strong>{event.title}</strong>
          <small>{dateLabel(event.occurred_at)} · {event.read?"Read":"Unread"}</small></Link>
        {!event.read && <AsyncForm action={async()=>{await api("food/notices/"+encodeURIComponent(event.key)+"/read","PUT");setRevision(value=>value+1);}}>
          {busy=><button className="text-button" disabled={busy}>Mark read</button>}</AsyncForm>}
      </li>)}</ul>}
    </section>
  </div>;
}

export function useNoticeRefresh(identity: string | undefined) {
  const [notices, setNotices] = useState<Notice[]>([]);
  useEffect(() => {
    if (!identity) return;
    let active = true;
    const key = "cravo-notices:" + identity;
    async function refresh() {
      try {
        const {notices:rows, delivery_enabled} = await api<{notices:Notice[];delivery_enabled:boolean}>("food/notices/refresh", "POST");
        if (!active) return;
        setNotices(rows);
        if (!delivery_enabled || !("Notification" in window) || Notification.permission !== "granted") return;
        const delivered = new Set<string>(JSON.parse(localStorage.getItem(key) ?? "[]"));
        for (const row of rows.filter(row => !row.read && !delivered.has(row.key) &&
          Date.now() - Date.parse(row.occurred_at) < 4 * 60_000).slice(0,2)) {
          const alert = new Notification(row.title, {tag:row.key});
          alert.onclick = () => {window.focus(); if(navPaths.has(row.path)) window.location.assign(row.path);};
          delivered.add(row.key);
        }
        localStorage.setItem(key,JSON.stringify([...delivered].slice(-60)));
      } catch { /* In-app history remains available when browser delivery is blocked. */ }
    }
    void refresh();
    const timer=window.setInterval(()=>void refresh(),60_000);
    return ()=>{active=false;window.clearInterval(timer);};
  },[identity]);
  return identity ? notices : [];
}
