"use client";

import { ArrowLeft, ArrowRight, Bell, CalendarDays, Check, Clock3, PackageOpen, Plus, ShoppingBasket } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Alert, AsyncForm, Blank } from "./common";
import { StepLine } from "./comparison";
import { api, dateLabel, indiaToday, type Meal } from "./data";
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
        setContext(await api<Context>("food/context","PUT",updated));setMessage("Preferences saved.");onSaved?.();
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
          <label>When comparing meals, prioritize<select defaultValue={context.preference} name="preference">
            <option value="balanced">Balance cost and time</option><option value="low-cost">Lower checkout cost</option>
            <option value="convenience">Convenience and speed</option></select></label>
        </>}
        <button className="button primary" disabled={busy}><Check size={16} />{busy ? "Saving…" : notices ? "Save preferences" : "Save location preferences"}</button>
        {message && <p role="status">{message}</p>}
      </>}</AsyncForm>}
  </section>;
}

export function PantryPage() {
  const [items, setItems] = useState<Pantry[]>([]);
  const [ingredients, setIngredients] = useState<IngredientChoice[]>([]);
  const [selected, setSelected] = useState("");
  const [search, setSearch] = useState("");
  const [state, setState] = useState({loading:true,error:""});
  const [revision, setRevision] = useState(0);
  const [message, setMessage] = useState("");
  const current = items.find(item => item.id === selected);
  useEffect(() => {
    const stop = new AbortController();
    Promise.all([api<Pantry[]>("food/pantry","GET",undefined,stop.signal),api<IngredientChoice[]>("food/ingredients","GET",undefined,stop.signal)])
      .then(([stock,products])=>{setItems(stock);setIngredients(products);setState({loading:false,error:""});})
      .catch(error=>{if(!stop.signal.aborted) setState({loading:false,error:error.message});});
    return () => stop.abort();
  }, [revision]);
  const rows = items.filter(item => item.name.toLowerCase().includes(search.trim().toLowerCase()));
  return <div className="phase3-page"><KitchenNav />
    <section className="surface pantry-entry">
      <div className="section-heading"><div><h2>What’s in your kitchen?</h2>
        <p className="muted">Track usable quantities for meal matches, checkout estimates and shopping lists.</p></div></div>
      <AsyncForm key={selected + ":" + (current?.grams ?? "new")} action={async form => {
        if (!selected) throw new Error("Choose an ingredient.");
        await api("food/pantry/" + selected,"PUT", {
          grams:Number(form.get("grams")),expires_on:form.get("expiry") || null,
        });
        setMessage("Pantry updated.");setRevision(value=>value+1);setSelected("");
      }}>{busy => <>
        <div className="fields kitchen-fields">
          <label>Ingredient<select value={selected} onChange={event=>setSelected(event.target.value)} required>
            <option value="">Choose an ingredient</option>{ingredients.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
          <label>Quantity (g)<input type="number" name="grams" min={1} max={50000} defaultValue={current?.grams} required /></label>
          <label>Expiry date (optional)<input name="expiry" type="date" defaultValue={current?.expires_on ?? ""} /></label>
        </div>
        <button className="button primary" disabled={busy || state.loading}><Plus size={17} />{busy ? "Saving…" : current ? "Update ingredient" : "Add ingredient"}</button>
      </>}</AsyncForm>
    </section>
    <section className="surface pantry-list"><div className="section-heading"><h2>Your pantry</h2>
      <label><span className="sr-only">Search pantry</span><input type="search" placeholder="Search pantry" value={search} onChange={event=>setSearch(event.target.value)} /></label></div>
      {message && <p role="status" className="muted">{message}</p>}
      {state.error ? <><Alert>{state.error}</Alert><button className="button secondary" onClick={()=>setRevision(value=>value+1)}>Try again</button></> :
        state.loading ? <p role="status">Loading pantry…</p> :
        !rows.length ? <Blank title={items.length ? "No matching ingredients" : "Your pantry is empty"} /> :
        <ul className="work-rows">{rows.map(item => <li key={item.id}><span><strong>{item.name}</strong>
          <small>{item.expired ? "Expired · " : ""}{item.expires_on ? "Expires " + dateLabel(item.expires_on) : "No expiry date recorded"}</small>
        </span><span>{item.grams} g</span><button className="text-button" onClick={()=>setSelected(item.id)} aria-label={"Edit "+item.name}>Edit</button>
          <AsyncForm action={async ()=> {await api("food/pantry/"+item.id,"DELETE");setMessage("Ingredient removed.");setRevision(value=>value+1);if (selected===item.id)setSelected("");}}>
            {busy=><button className="text-button danger" disabled={busy} aria-label={"Remove "+item.name}>Remove</button>}</AsyncForm></li>)}</ul>}
      <Link href="/check-in" className="text-button">Find meals with ingredients I have <ArrowRight size={17} /></Link>
    </section>
  </div>;
}

type Plan = { start:string;end:string;meals:{day:string;slot:string;recipe_id:string;name:string;servings:number}[];
  shopping:{id:string;name:string;grams:number;missing:number}[] };

function DatePlus(day: string, offset: number) {
  const value = new Date(day + "T12:00:00Z");
  value.setUTCDate(value.getUTCDate() + offset);
  return value.toISOString().slice(0,10);
}

export function PlanPage() {
  const query = useSearchParams();
  const [start, setStart] = useState(indiaToday);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [meals, setMeals] = useState<Meal[]>([]);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const [message, setMessage] = useState("");
  useEffect(() => {
    const stop = new AbortController();
    Promise.all([api<Plan>("food/plan?start="+start,"GET",undefined,stop.signal),api<Meal[]>("recipes","GET",undefined,stop.signal)])
      .then(([schedule,catalog])=>{setPlan(schedule);setMeals(catalog);setError("");})
      .catch(failure=>{if(!stop.signal.aborted)setError(failure.message);});
    return () => stop.abort();
  }, [start,revision]);
  return <div className="phase3-page"><KitchenNav />
    <section className="surface">
      <div className="section-heading"><h2>Add to your week</h2><label><span className="sr-only">Week begins on</span><input type="date"
        value={start} aria-label="Week begins on" onChange={event=>{if(event.target.value)setStart(event.target.value);}} /></label></div>
      <PlanEditor key={start + ":" + (query.get("recipe") ?? "")} start={start} recipes={meals}
        initial={query.get("recipe") ?? ""} onSaved={() => {
          setMessage("Meal saved to your plan."); setRevision(value => value + 1);
        }} />
      {message && <p role="status">{message}</p>}
    </section>
    {error ? <><Alert>{error}</Alert><button className="button secondary" onClick={()=>setRevision(value=>value+1)}>Try again</button></> :
      !plan ? <p role="status">Loading meal plan…</p> : <div className="analytics-grid">
      <section className="surface"><h2><CalendarDays size={19} />{dateLabel(plan.start)} – {dateLabel(plan.end)}</h2>
        {!plan.meals.length ? <Blank title="Your week is open" /> :
          <ul className="work-rows">{plan.meals.map(row => <li key={row.day+row.slot}>
            <Link href={"/recipes?recipe="+row.recipe_id}><strong>{row.name}</strong><small>{dateLabel(row.day)} · {row.slot} · {row.servings} serving(s)</small></Link>
            <AsyncForm action={async ()=>{await api("food/plan/"+row.day+"/"+row.slot,"DELETE");setMessage("Meal removed from your plan.");setRevision(value=>value+1);}}>
              {busy=><button className="text-button danger" disabled={busy}>Remove</button>}</AsyncForm></li>)}</ul>}
      </section>
      <section className="surface"><h2><ShoppingBasket size={19} />Shopping list</h2>
        <p className="muted">Quantities aggregate across the week and account for the date each pantry item expires.</p>
        {!plan.shopping.some(row=>row.missing) ? <Blank title="Nothing on your list yet" /> :
          <ul className="work-rows">{plan.shopping.filter(row=>row.missing).map(row=><li key={row.id}><strong>{row.name}</strong><span>{row.missing} g</span></li>)}</ul>}
      </section></div>}
  </div>;
}

function PlanEditor({ start, recipes, initial, onSaved }: {
  start: string; recipes: Meal[]; initial: string; onSaved: () => void;
}) {
  const [recipe, setRecipe] = useState(initial);
  const [draft, setDraft] = useState({ day: start, slot: "dinner", servings: "1" });
  const [step, setStep] = useState(0);
  const dayInput = useRef<HTMLInputElement>(null);
  useEffect(() => { if (step === 1) dayInput.current?.focus(); }, [step]);
  return <><StepLine titles={["Choose a dish", "Schedule it"]} step={step} />
    {step === 0 ? <AsyncForm key="dish" action={async () => setStep(1)}>{() => <>
      <label>Recipe<select value={recipe} name="meal" onChange={event => setRecipe(event.target.value)} required>
        <option value="">Choose a meal</option>{recipes.map(meal => <option key={meal.id} value={meal.id}>{meal.name}</option>)}
      </select></label>
      <button className="button primary" disabled={!recipes.length}>Continue to schedule <ArrowRight size={17} /></button>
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
      <label>Category<select name="category" value={category} onChange={event=>setCategory(event.target.value)}>
        <option value="meal">Meal</option><option value="budget">Budget review</option><option value="hydration">Hydration</option><option value="planning">Plan meals</option><option value="weekly-budget">Weekly spending summary</option>
      </select></label>
    </div>
    <label className="toggle-row"><input name="enabled" type="checkbox" defaultChecked={item?.enabled ?? true} /> {category === "weekly-budget" ? "Repeat on Sundays" : "Repeat each day"}</label>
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
  return <div className="phase3-page"><KitchenNav />
    {error && <><Alert>{error}</Alert><button className="button secondary" onClick={()=>setRevision(value=>value+1)}>Try again</button></>}
    <section className="surface"><div className="section-heading"><h2>{edit ? "Edit reminder" : "Add a daily reminder"}</h2>
      {edit && <button className="text-button" onClick={()=>setEdit(undefined)}>Cancel editing</button>}</div>
      <ReminderEditor key={(edit?.id ?? "new")+":"+revision} item={edit} onSaved={()=>{setEdit(undefined);setRevision(value=>value+1);setMessage("Reminder saved.");}} />
    </section>
    <section className="surface"><div className="section-heading"><h2>Scheduled reminders</h2>
      <button className="button secondary" onClick={()=>void permission()}>Enable browser alerts</button></div>
      {message && <p role="status" className="muted">{message}</p>}
      <p className="muted">Browser alerts work while a signed-in Cravo tab is open.</p>
      {!items.length ? <Blank title="No daily reminders yet" />:
        <ul className="work-rows">{items.map(item=><li key={item.id}><Clock3 size={17} /><span><strong>{item.label}</strong>
          <small>{item.time} · {item.enabled ? item.category === "weekly-budget" ? "Sundays" : "Daily" : "Paused"}{item.snooze_until && new Date(item.snooze_until) > new Date() && " · Snoozed"}</small></span>
          <button className="text-button" onClick={()=>setEdit(item)} aria-label={"Edit "+item.label}>Edit</button>
          <AsyncForm action={async()=>{await api("food/reminders/"+item.id+"/snooze","POST");setRevision(value=>value+1);setMessage("Snoozed for 30 minutes.");}}>
            {busy=><button className="text-button" disabled={busy || !item.enabled}>Snooze</button>}</AsyncForm>
          <AsyncForm action={async()=>{await api("food/reminders/"+item.id,"DELETE");setRevision(value=>value+1);setMessage("Reminder removed.");}}>
            {busy=><button className="text-button danger" disabled={busy} aria-label={"Remove "+item.label}>Remove</button>}</AsyncForm>
        </li>)}</ul>}
    </section>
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
