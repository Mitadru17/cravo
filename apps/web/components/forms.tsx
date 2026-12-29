"use client";

import { ArrowLeft, ArrowRight, Check, CookingPot, Mail, Wallet, Beef, Egg, Leaf, Sprout, Scale, Dumbbell, Wheat, Thermometer, Microwave, Coffee, Clock3, MapPin, UserRound, Utensils } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { AsyncForm } from "./common";
import { StepLine } from "./comparison";
import { DetectLocation, type ShoppingLocation } from "./shopping-location";
import { Brand } from "./brand";
import { VisualChoice } from "./visual-choice";
import { api, cash, categories, cities, diets, indiaToday, monthDates, paise, tools, values,
  type Budget, type Expense, type Profile, type Tool, type Viewer } from "./data";

const initial: Profile = {
  name: "", city: "Bengaluru", diet: "vegetarian", goal: "balanced", minutes: 25, exclusions: [],
  equipment: [], reminder: true, daily_calorie_target: null,
};

export function Access({ mode, onAccess }: { mode: "login" | "register" | "demo"; onAccess: () => Promise<void> }) {
  return <main id="main" className="access-page">
    <Link href="/" className="access-logo" aria-label="Cravo home"><Brand /></Link>
    <div className="access-art"><Image src="/food/thali.webp" fill sizes="(max-width: 760px) 100vw, 50vw" alt="" priority /></div>
    <section className="access-body">
      <Link href="/" className="back-link"><ArrowLeft size={16} /> Back to Cravo</Link>
      <h1>{mode === "login" ? "Welcome back." : mode === "demo" ? "Try a student kitchen." : "Let’s set the table."}</h1>
      <p>{mode === "demo" ? "Choose a sample profile to try the recommendations and spending ledger."
        : mode === "login" ? "Sign in to your meal planner and food budget."
        : "Create your account, then tell us how you eat and what you can cook with."}</p>
      <AsyncForm action={async (form) => {
        if (mode === "demo") await api("auth/demo?persona=" + String(form.get("persona")), "POST");
        else await api("auth/" + mode, "POST", { email: form.get("email"), password: form.get("password") });
        await onAccess();
      }}>
        {busy => <>
          {mode === "demo" ? <label>Demo profile<select name="persona">
            <option value="student">Aarav · student on a budget</option><option value="hostel">Meera · kettle only, peanut exclusion</option>
            <option value="protein">Kabir · high-protein eggetarian</option>
          </select></label> : <>
            <label>Email address<input name="email" type="email" autoComplete="email" maxLength={254} required placeholder="you@example.com" /></label>
            <label>Password<input name="password" type="password" minLength={10} maxLength={128}
              autoComplete={mode === "login" ? "current-password" : "new-password"} required placeholder="At least 10 characters" /></label>
          </>}
          <button className="button primary" disabled={busy}>{busy ? "Opening Cravo…" :
            mode === "demo" ? "Open demo" : mode === "login" ? "Sign in" : "Create account"}<ArrowRight size={18} /></button>
        </>}
      </AsyncForm>
      {mode !== "demo" && <p className="switch-copy">{mode === "login" ? "New to Cravo?" : "Already have an account?"}{" "}
        <Link href={mode === "login" ? "/register" : "/login"}>{mode === "login" ? "Create an account" : "Sign in"}</Link></p>}
    </section>
  </main>;
}

function readProfile(data: FormData, base: Profile) {
  return {
    ...base, name: String(data.get("name") ?? base.name), city: (data.get("city") ?? base.city) as Profile["city"],
    diet: (data.get("diet") ?? base.diet) as Profile["diet"], goal: (data.get("goal") ?? base.goal) as Profile["goal"],
    minutes: Number(data.get("minutes") ?? base.minutes),
    exclusions: data.has("exclusions") ? values(data.get("exclusions")) : base.exclusions,
    equipment: data.has("tools_present") ? data.getAll("equipment") as Tool[] : base.equipment,
    reminder: data.has("reminder_present") ? data.has("reminder") : base.reminder,
    daily_calorie_target: data.has("daily_calorie_target")
      ? String(data.get("daily_calorie_target") ?? "").trim() ? Number(data.get("daily_calorie_target")) : null
      : base.daily_calorie_target ?? null,
  };
}

function IdentityFields({ profile, detected }: { profile: Profile; detected?:ShoppingLocation }) {
  return <div className="fields">
    <label>Your name<input name="name" autoComplete="given-name" maxLength={60} required defaultValue={profile.name} placeholder="First name" /></label>
    <label>City<select key={detected?.city} name="city" defaultValue={detected?.city ?? profile.city}>{cities.map(city => <option key={city}>{city}</option>)}</select></label>
  </div>;
}

const dietOptions = [
  {value: "omnivore", label: diets.omnivore, image: "/food/chicken-biryani.webp", icon: Beef},
  {value: "eggetarian", label: diets.eggetarian, image: "/food/tomato-egg-bhurji.webp", icon: Egg},
  {value: "vegetarian", label: diets.vegetarian, image: "/food/palak-paneer.webp", icon: Leaf},
  {value: "vegan", label: diets.vegan, image: "/food/kadala-curry.webp", icon: Sprout},
];
const goalOptions = [
  {value: "balanced", label: "Balanced meals", icon: Scale},
  {value: "high-protein", label: "More protein", icon: Dumbbell},
  {value: "high-fibre", label: "More fibre", icon: Wheat},
];
const equipmentOptions = [
  {value: "kettle", label: tools.kettle, icon: Coffee},
  {value: "stove", label: tools.stove, icon: CookingPot},
  {value: "microwave", label: tools.microwave, icon: Microwave},
  {value: "thermometer", label: tools.thermometer, icon: Thermometer},
];

function FoodFields({ profile }: { profile: Profile }) {
  return <>
    <VisualChoice legend="Diet" name="diet" selected={profile.diet} options={dietOptions} />
    <VisualChoice legend="Nutrition goal" name="goal" selected={profile.goal} options={goalOptions} />
    <div className="fields">
      <label>Daily calorie target (kcal) <small>Optional, for tracking</small>
        <input name="daily_calorie_target" type="number" inputMode="numeric" min={1} max={20000} step={1}
          placeholder="No target" defaultValue={profile.daily_calorie_target ?? ""} />
      </label>
      <label>Allergies and ingredients to avoid <small>Separate with commas</small>
        <input name="exclusions" defaultValue={profile.exclusions.join(", ")} placeholder="Peanut, dairy, onion…" maxLength={550} />
      </label>
    </div>
  </>;
}

function KitchenFields({ profile }: { profile: Profile }) {
  const [minutes, setMinutes] = useState(String(profile.minutes));
  return <>
    <input type="hidden" name="tools_present" value="yes" />
    <VisualChoice legend="What can you cook with?" name="equipment" selected={profile.equipment} options={equipmentOptions} multiple />
    <small className="muted">Select none for no-cook meals.</small>
    <div className="visual-time">
      <label>Usual preparation time (minutes)<input name="minutes" type="number" min="1" max="180" value={minutes}
        onChange={event => setMinutes(event.target.value)} required /></label>
      <div className="visual-presets" aria-label="Preparation time shortcuts">
        {[10, 15, 25, 45].map(value => <button type="button" className="visual-preset" aria-pressed={Number(minutes) === value}
          key={value} onClick={() => setMinutes(String(value))}><Clock3 size={15} />{value} min</button>)}
      </div>
    </div>
  </>;
}

export function Onboarding({ onDone, onLogout, identity }: { onDone: () => Promise<void>; onLogout: () => void; identity:string }) {
  const key = "cravo-onboarding:" + identity;
  const [stored] = useState<{step:number;profile:Profile;budget:string;location?:ShoppingLocation}|null>(()=>{
    try {return JSON.parse(sessionStorage.getItem(key) ?? "null");} catch {return null;}
  });
  const [step, setStep] = useState(stored?.step ?? 0);
  const [detected, setDetected] = useState(stored?.location);
  const [profile, setProfile] = useState(stored?.profile ?? initial);
  const [budget, setBudget] = useState(stored?.budget ?? "");
  function draft(nextStep:number, next:Profile, amount=budget) {
    try {sessionStorage.setItem(key,JSON.stringify({step:nextStep,profile:next,budget:amount,location:detected}));} catch {}
  }
  const titles = ["First, the basics.", "What’s on your plate?", "Tell us about your kitchen.", "Set your food budget."];
  const copy = ["Your city helps Cravo estimate what ingredients cost.", "We’ll use this to filter and rank meal ideas.",
    "A kettle and a few minutes are enough to get started.", "Set a limit for this month or add one later from Food budget."];
  return <main id="main" className="onboarding-page">
    <header><Brand /><button className="text-button" onClick={()=>{sessionStorage.removeItem(key);onLogout();}}>Sign out</button></header>
    <section className="onboarding-body">
      <p className="onboard-progress">Step {step+1} of 4</p>
      <div className="steps" role="progressbar" aria-label="Onboarding progress" aria-valuemin={1} aria-valuemax={4} aria-valuenow={step+1}>
        {[UserRound, Utensils, CookingPot, Wallet].map((Icon, index) => <span key={index} className={index <= step ? "done" : ""}><Icon size={18} /><small>{["About you", "Food", "Kitchen", "Budget"][index]}</small></span>)}</div>
      <h1>{titles[step]}</h1><p>{copy[step]}</p>
      <AsyncForm key={step} action={async (form) => {
        const next = readProfile(form, profile);
        if (step < 3) {
          if (!next.name.trim()) throw new Error("Enter your name to continue.");
          draft(step+1,next);setProfile(next); setStep(step + 1); return;
        }
        const allocated = paise(form.get("budget"));
        if (allocated !== null) {
          const [starts, ends] = monthDates(indiaToday());
          await api("budgets", "POST", { starts, ends, allocated });
        }
        await api("profile", "PUT", next);
        if (detected?.city === next.city && detected.pincode) {
          try { await api("food/location", "PUT", {
            city:detected.city, area:detected.area, pincode:detected.pincode,
            state:detected.state, source:detected.source, point:detected.point,
            pincode_approximate:detected.pincode_approximate,
          }); }
          catch { /* The saved profile can use the toolbar location editor. */ }
        }
        sessionStorage.removeItem(key);
        await onDone();
      }}>{busy => <>
        {step === 0 && <><IdentityFields profile={profile} detected={detected} />
          <DetectLocation onDetected={setDetected} />
          {detected && <p role="status" className="location-found">{[detected.area,detected.city,
            detected.pincode_approximate ? `Suggested pincode ${detected.pincode}` : detected.pincode].filter(Boolean).join(" · ")}</p>}</>}
        {step === 1 && <FoodFields profile={profile} />}
        {step === 2 && <KitchenFields profile={profile} />}
        {step === 3 && <><div className="visual-profile-summary"><span><UserRound size={17} />{profile.name}</span><span><MapPin size={17} />{profile.city}</span><span><Utensils size={17} />{diets[profile.diet]}</span><span><CookingPot size={17} />{profile.equipment.length ? profile.equipment.map(tool=>tools[tool]).join(", ") : "No cooking tools"}</span></div>
        <label>Monthly amount in ₹ <small>Optional</small>
          <input name="budget" type="number" min="1" max="100000" step=".01" inputMode="decimal"
            value={budget} onChange={event => {setBudget(event.target.value);draft(step,profile,event.target.value);}} placeholder="3000" />
        </label><div className="visual-presets" aria-label="Monthly budget shortcuts">{[1500, 3000, 5000].map(amount => <button type="button" className="visual-preset" key={amount} aria-pressed={Number(budget) === amount} onClick={() => {setBudget(String(amount)); draft(step,profile,String(amount));}}>₹{amount.toLocaleString("en-IN")}</button>)}</div></>}
        <div className="form-actions">
          {step > 0 && <button type="button" className="button secondary" onClick={event => {const form=event.currentTarget.form;const next=form?readProfile(new FormData(form),profile):profile;draft(step-1,next);setProfile(next);setStep(step-1);}} disabled={busy}><ArrowLeft size={17} /> Back</button>}
          <button className="button primary" disabled={busy}>{busy ? "Saving…" : step === 3 ? "Go to Today" : "Continue"}<ArrowRight size={17} /></button>
        </div>
      </>}</AsyncForm>
    </section>
  </main>;
}

export function ProfileForm({ viewer, onSaved, onLogout, onDelete }: {
  viewer: Viewer & { profile: Profile }; onSaved: (profile: Profile) => void;
  onLogout: () => void; onDelete: () => void;
}) {
  return <>
    <section className="surface profile-form">
      <h2>Your meal preferences</h2>
      <AsyncForm action={async form => {
        const saved = await api<Profile>("profile", "PUT", readProfile(form, viewer.profile));
        onSaved(saved);
      }}>{busy => <>
        <IdentityFields profile={viewer.profile} /><FoodFields profile={viewer.profile} /><KitchenFields profile={viewer.profile} />
        <input type="hidden" name="reminder_present" value="yes" />
        <label className="toggle-row"><input name="reminder" type="checkbox" defaultChecked={viewer.profile.reminder} /> Show a daily check-in reminder</label>
        <button className="button primary" disabled={busy}><Check size={16} />{busy ? "Saving…" : "Save preferences"}</button>
      </>}</AsyncForm>
    </section>
    <section className="surface account"><h2>Account</h2>
      <p><Mail size={16} /> {viewer.demo ? "Demo account (sample data)" : viewer.email}</p>
      <div className="form-actions"><button className="button secondary" onClick={onLogout}>Sign out</button>
        <button className="text-button danger" onClick={onDelete}>Delete account</button></div>
    </section>
  </>;
}

export function BudgetForm({ active, today, onSaved }: { active: Budget | null; today: string; onSaved: () => void }) {
  const [starts, ends] = monthDates(today);
  const [kind, setKind] = useState(active ? "current" : "monthly");
  const [draft, setDraft] = useState({ starts: active?.starts ?? starts, ends: active?.ends ?? ends,
    allocated: active ? String(active.allocated / 100) : "", limit: active?.daily_limit ? String(active.daily_limit / 100) : "" });
  const [step, setStep] = useState(0);
  const review = useRef<HTMLHeadingElement>(null);
  useEffect(() => { if (step === 1) review.current?.focus(); }, [step]);
  return <><StepLine titles={["Period and amount", "Review"]} step={step} />
    {step === 0 ? <AsyncForm key="details" action={async form => {
      const next = { starts: String(form.get("starts")), ends: String(form.get("ends")),
        allocated: String(form.get("allocated")), limit: String(form.get("limit")) };
      if (next.ends < next.starts) throw new Error("Choose an end date on or after the start date.");
      paise(next.allocated); paise(next.limit);
      setDraft(next); setStep(1);
    }}>{() => <>
      <label>Budget period<select value={kind} onChange={event => setKind(event.target.value)}>
        {active && <option value="current">Edit effective period</option>}
        <option value="monthly">This calendar month</option><option value="custom">Custom dates</option>
      </select></label>
      <div className="fields" key={kind}>
        <label>Start date<input name="starts" type="date" required defaultValue={kind === "current" ? active?.starts : kind === "custom" ? draft.starts : starts} readOnly={kind !== "custom"} /></label>
        <label>End date<input name="ends" type="date" required defaultValue={kind === "current" ? active?.ends : kind === "custom" ? draft.ends : ends} readOnly={kind !== "custom"} /></label>
      </div>
      <label>Food budget (₹)<input name="allocated" type="number" inputMode="decimal" min=".01" max="100000" step=".01" required
        defaultValue={draft.allocated} placeholder="3000" /></label>
      <label>Personal daily cap (₹) <small>Optional</small><input name="limit" type="number" inputMode="decimal" min=".01"
        max="100000" step=".01" defaultValue={draft.limit} /></label>
      <button className="button primary">Review budget <ArrowRight size={17} /></button>
    </>}</AsyncForm> : <AsyncForm key="review" action={async () => {
      await api<Budget>("budgets", "POST", { starts: draft.starts, ends: draft.ends,
        allocated: paise(draft.allocated), daily_limit: paise(draft.limit) });
      onSaved();
    }}>{busy => <>
      <h3 ref={review} tabIndex={-1}>Review your food budget</h3>
      <p>{cash(paise(draft.allocated) ?? 0)} · {draft.starts} to {draft.ends}</p>
      {draft.limit && <p>{cash(paise(draft.limit) ?? 0)} daily cap</p>}
      <div className="form-actions">
        <button type="button" className="button secondary" disabled={busy} onClick={() => setStep(0)}><ArrowLeft size={17} /> Back</button>
        <button className="button primary" disabled={busy}><Wallet size={17} /> {busy ? "Saving…" : "Save budget"}</button>
      </div>
    </>}</AsyncForm>}
  </>;
}

export function ExpenseForm({ expense, suggested, today, onSaved }: { expense?: Expense; suggested?: number | null; today: string; onSaved: () => void }) {
  const requestKey = useRef("");
  return <AsyncForm action={async form => {
    const body = { label: form.get("label"), category: form.get("category"), amount: paise(form.get("amount")), day: form.get("day") };
    requestKey.current ||= crypto.randomUUID();
    await api(expense ? "expenses/" + expense.id : "expenses", expense ? "PUT" : "POST",
      expense ? body : { ...body, request_key: requestKey.current });
    onSaved();
  }}>{busy => <>
    <label>What did you buy?<input name="label" required maxLength={100} defaultValue={expense?.label} placeholder="Campus lunch" /></label>
    <div className="fields">
      <label>Amount (₹)<input name="amount" type="number" inputMode="decimal" min=".01" max="100000" step=".01" required
        defaultValue={expense ? expense.amount / 100 : suggested != null ? suggested / 100 : undefined} placeholder="250" /></label>
      <label>Date<input name="day" type="date" max={today} defaultValue={expense?.day ?? today} required /></label>
    </div>
    <label>Category<select name="category" defaultValue={expense?.category ?? "Groceries"}>
      {categories.map(category => <option key={category}>{category}</option>)}</select></label>
    <button className="button primary" disabled={busy}>{busy ? "Recording…" : expense ? "Save changes" : "Record expense"}</button>
  </>}</AsyncForm>;
}
