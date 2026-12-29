"use client";

import {
  ArrowDownRight, ArrowRight, ArrowUpRight, Bell, BookOpen, CalendarDays, CircleCheck, Clock3, Compass, GitCompareArrows,
  House, Leaf, MapPin, PackageOpen, Plus, Settings2, Wallet, ScanLine, Utensils, Heart, ShieldCheck, UserRound, Menu, X,
} from "lucide-react";
import dynamic from "next/dynamic";
import { motion, useReducedMotion } from "motion/react";
import Link from "next/link";
import Image from "next/image";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { Alert, AsyncForm, MealImage, Modal } from "./common";
import { Brand } from "./brand";
import { Access, Onboarding } from "./forms";
import { BudgetMeter, BudgetPage, ExpenseRows, HistoryPage } from "./ledger";
import { useNoticeRefresh } from "./notices";
import { NutritionSummary, nutritionForDate } from "./nutrition";
import nutritionStyles from "./nutrition.module.css";

import { LocationButton, ShoppingLocationProvider } from "./shopping-location";
import { dadiCue } from "./dadi-settings";
import type { Notice } from "./phase3-data";
import {
  api, ApiError, cash, dateLabel, indiaToday, monthDates, type DashboardData,
  type Expense, type Meal, type Profile, type Result, type Viewer,
} from "./data";

const foodLoading = () => <p role="status">Loading meal tools…</p>;
const MealIntent = dynamic(() => import("./intent").then(module=>module.MealIntent), {loading:()=> <div className="surface" role="status">Loading meal search…</div>});
const ExpenseForm = dynamic(() => import("./expense-form").then(module=>module.ExpenseForm), {loading:foodLoading});
const BudgetForm = dynamic(() => import("./forms").then(module=>module.BudgetForm), {loading:foodLoading});
const ProfileForm = dynamic(() => import("./forms").then(module=>module.ProfileForm), {loading:foodLoading});
const LivingDadi = dynamic(() => import("./assistant").then(module => module.LivingDadi));
const CommercePage = dynamic(() => import("./commerce").then(module => module.CommercePage), { loading: foodLoading });
const MarketsPage = dynamic(() => import("./markets").then(module => module.MarketsPage), { loading: foodLoading });
const PermissionCenter = dynamic(() => import("./preferences-center").then(module => module.PermissionCenter), {loading:()=> <section className="surface" role="status">Loading preferences…</section>});
const TastePanel = dynamic(() => import("./preferences-center").then(module => module.TastePanel), {loading:()=> <section className="surface" role="status">Loading preferences…</section>});
const ContextSettings = dynamic(() => import("./kitchen").then(module => module.ContextSettings), {loading:()=> <section className="surface" role="status">Loading preferences…</section>});
const PantryImportPage = dynamic(() => import("./pantry-import").then(module => module.PantryImportPage), { loading: foodLoading });
const PantryPage = dynamic(() => import("./kitchen").then(module => module.PantryPage), { loading: foodLoading });
const PlanPage = dynamic(() => import("./kitchen").then(module => module.PlanPage), { loading: foodLoading });
const ReminderPage = dynamic(() => import("./kitchen").then(module => module.ReminderPage), { loading: foodLoading });
const CheckIn = dynamic(() => import("./food").then(module => module.CheckIn), { loading: foodLoading });
const Discover = dynamic(() => import("./discover").then(module => module.Discover), { loading: foodLoading });
const RecipeDetail = dynamic(() => import("./food").then(module => module.RecipeDetail));
const Recommendations = dynamic(() => import("./food").then(module => module.Recommendations), { loading: foodLoading });

const navigation = [
  { path: "/today", label: "Today", icon: House },
  { path: "/recipes", label: "Discover", icon: Compass },
  { path: "/compare", label: "Compare", icon: GitCompareArrows },
  { path: "/markets", label: "Local markets", icon: MapPin },
  { path: "/plan", label: "Plan", icon: CalendarDays },
  { path: "/pantry", label: "Pantry", icon: PackageOpen },
  { path: "/budget", label: "Food budget", icon: Wallet },
  { path: "/history", label: "Activity", icon: BookOpen },
  { path: "/reminders", label: "Reminders", icon: Bell },
];
function NavigationDrawer({view,profile, demo}: {view:string;profile:Profile;demo:boolean}) {
  const drawer = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const initials = profile.name.trim().slice(0,1).toUpperCase();
  function closeMenu() { drawer.current?.close(); }
  return <>
    <button ref={trigger} type="button" className="icon-button toolbar-menu" aria-label="Open navigation menu"
      aria-controls="main-navigation-drawer" aria-expanded={open} onClick={() => {
        drawer.current?.showModal();setOpen(true);closeButton.current?.focus();
      }}><Menu size={24} strokeWidth={1.8} /></button>
    <dialog ref={drawer} className="navigation-drawer" id="main-navigation-drawer" aria-label="Navigation menu"
      onClick={event => { if (event.target === event.currentTarget) closeMenu(); }}
      onClose={() => {setOpen(false);trigger.current?.focus();}}>
      <div className="navigation-drawer-inner">
        <div className="navigation-drawer-head"><Link href="/today" aria-label="Cravo Today" onClick={closeMenu}><Brand /></Link>
          <button ref={closeButton} type="button" className="icon-button" onClick={closeMenu} aria-label="Close navigation menu"><X size={23} /></button></div>
        <nav aria-label="Main navigation">{navigation.map(({path,label,icon:Icon}) =>
          <Link href={path} onClick={closeMenu} key={path}
            className={view === path || path === "/today" && view === "/check-in" || path === "/pantry" && view === "/pantry/import" ? "active" : ""}
            aria-current={view === path ? "page" : undefined}><Icon size={20} strokeWidth={1.75} />{label}</Link>)}</nav>
        <Link className="sidebar-account" href="/settings" onClick={closeMenu}><span className="avatar">{initials}</span>
          <span><strong>{profile.name}</strong><small>{demo ? "Demo account" : profile.city}</small></span><Settings2 size={17} /></Link>
      </div>
    </dialog>
  </>;
}
const headings: Record<string, [string, string]> = {
  "/recipes": ["Discover", "Search dishes, browse ingredients and keep the recipes you want to make."],
  "/compare": ["Compare", "See what groceries cost, look up a ready meal or compare it with cooking."],
  "/markets": ["Local markets", "Find food shops near you and look up dated regional prices."],
  "/pantry": ["Pantry", "Use what you have before you shop for more."],
  "/pantry/import": ["Add groceries", "Bring a receipt, scan a pack or choose foods to stock your kitchen."],
  "/plan": ["Meal plan", "Sort out the week and turn it into a shopping list."],
  "/reminders": ["Reminders", "Set a time for meals, planning or a budget check."],
  "/budget": ["Food budget", "See what you’ve spent and what’s left for food."],
  "/history": ["Activity", "Review what you ate and spent, day by day."],
  "/settings": ["Settings", "Update your diet, kitchen and nutrition goals."],
  "/check-in": ["What works today?", "Tell us what you have time, money and equipment for."],
};

const LEDGER_TTL = 30_000;
const FEATURED_TTL = 120_000;

type Dialog = { kind: "budget" | "erase" | "calorie" } | { kind: "expense"; amount?:number|null } | { kind: "edit" | "delete"; expense: Expense };

const settingsSections = [
  {id:"profile", label:"Meal profile", icon:UserRound},
  {id:"taste", label:"Food & taste", icon:Heart},
  {id:"location", label:"Location", icon:MapPin},
  {id:"privacy", label:"Privacy & Dadi", icon:ShieldCheck},
] as const;

function Settings({ viewer, onSaved, onLogout, onDelete }: {viewer: Viewer & {profile: Profile}; onSaved:(profile: Profile)=>void; onLogout:()=>void; onDelete:()=>void}) {
  const [section, setSection] = useState<typeof settingsSections[number]["id"]>("profile");
  const [visited, setVisited] = useState<Set<string>>(()=>new Set(["profile"]));
  const reduced = useReducedMotion();
  return <div className="visual-settings">
    <nav aria-label="Settings categories" className="settings-category-grid">
      {settingsSections.map(({ id, label, icon: Icon }) => <motion.button whileTap={reduced ? undefined : {scale:.96}} type="button" aria-pressed={section === id}
        aria-controls={"settings-" + id} key={id} onClick={() => {setSection(id);setVisited(previous=>new Set([...previous,id]));}}>
        <Icon size={23} strokeWidth={1.75} /><span>{label}</span>
      </motion.button>)}
    </nav>
    <section id="settings-profile" hidden={section !== "profile"} className="settings-pane"><ProfileForm viewer={viewer} onSaved={onSaved} onLogout={onLogout} onDelete={onDelete}/></section>
    <section id="settings-taste" hidden={section !== "taste"} className="settings-pane">{visited.has("taste") && <TastePanel />}</section>
    <section id="settings-location" hidden={section !== "location"} className="settings-pane">
      <section className="surface profile-location"><div><h2>Shopping location</h2><p className="muted">Delivery and local shops.</p></div><LocationButton /></section>
      {visited.has("location") && <ContextSettings />}
    </section>
    <section id="settings-privacy" hidden={section !== "privacy"} className="settings-pane">{visited.has("privacy") && <PermissionCenter />}</section>
  </div>;
}

function Today({ profile, data, result, featured, onMeal, onBudget, onExpense, onTarget, alerts }: {
  profile: Profile; data: DashboardData | null; result: Result | null; featured: Meal[];
  onMeal: (meal: Meal) => void; onBudget: () => void; onExpense: (amount?:number|null) => void; onTarget:()=>void; alerts:Notice[];
}) {
  const budget = data?.budgets.active;
  const today = data?.budgets.today ?? indiaToday();
  const [monthStart, monthEnd] = monthDates(today);
  const period = budget && (budget.starts !== monthStart || budget.ends !== monthEnd)
    ? dateLabel(budget.starts) + " – " + dateLabel(budget.ends)
    : dateLabel(today, { month: "long" });
  const last = data?.history.last_checkin;
  const checkedInToday = last && dateLabel(last, { year: "numeric", month: "numeric", day: "numeric" }) ===
    dateLabel(today, { year: "numeric", month: "numeric", day: "numeric" });
  const todayNutrition = data ? nutritionForDate(data.history, today) : null;
  return <>
    <div className="page-head today-heading">
      <div><h1>Hi, {profile.name.split(" ")[0]}<span>.</span></h1><p>What are we eating today?</p></div>
      <button className="button secondary" onClick={() => onExpense()}><Plus size={17} /> Log expense</button>
    </div>
    <MealIntent onMeal={onMeal} onExpense={onExpense} />
    <section className="dashboard-shortcuts">
      <div className="section-heading"><h2>Quick actions</h2></div>
      <div className="dashboard-action-grid">
        <Link href="/recipes" className="dashboard-action has-photo"><span className="dashboard-action-photo"><Image src="/food/masoor-dal-and-rice.webp" alt="" fill sizes="160px" unoptimized /></span><strong>Find recipes</strong><ArrowUpRight size={16} /></Link>
        <Link href="/check-in" className="dashboard-action"><span className="dashboard-action-icon"><Utensils size={24} /></span><strong>Meal check-in</strong><ArrowUpRight size={16} /></Link>
        <Link href="/pantry/import" className="dashboard-action"><span className="dashboard-action-icon"><ScanLine size={24} /></span><strong>Scan groceries</strong><ArrowUpRight size={16} /></Link>
        <Link href="/pantry" className="dashboard-action"><span className="dashboard-action-icon"><PackageOpen size={24} /></span><strong>My pantry</strong><ArrowUpRight size={16} /></Link>
        <Link href="/plan" className="dashboard-action"><span className="dashboard-action-icon"><CalendarDays size={24} /></span><strong>Plan meals</strong><ArrowUpRight size={16} /></Link>
        <Link href="/reminders" className="dashboard-action"><span className="dashboard-action-icon"><Bell size={24} /></span><strong>Reminders</strong><ArrowUpRight size={16} /></Link>
      </div>
    </section>
    {data && todayNutrition ? <div className={`after-intent ${nutritionStyles.overview}`}>
      <section className="today-budget">
        <div className="section-heading"><h2><Wallet size={20} /> Food budget</h2><Link href="/budget" className="icon-button" aria-label="Open food budget"><ArrowUpRight size={21} /></Link></div>
        {budget ? <>
          <BudgetMeter budget={budget} period={period} />
          <div className="today-budget-stats"><div><span><CalendarDays size={17} /> Available today</span><strong>{cash(budget.daily_left)}</strong></div><div><span><Clock3 size={17} /> Days remaining</span><strong>{budget.days}</strong></div></div>
        </> : <div className="budget-empty"><p>Set a budget to see what you can spend on food today.</p>
          <button className="button secondary" onClick={onBudget}>Set food budget <ArrowRight size={17} /></button></div>}
      </section>
      <section className="surface">
        <div className="section-heading"><h2>Nutrition today</h2><Link href="/history" className="icon-button" aria-label="Open nutrition history"><ArrowUpRight size={21} /></Link></div>
        <NutritionSummary summary={todayNutrition} target={profile.daily_calorie_target} onTarget={onTarget} showLog />
        {profile.reminder && !checkedInToday && <Link className="check-reminder" href="/check-in"><Leaf size={17} /> Do a daily check-in <ArrowDownRight size={16} /></Link>}
      </section>
    </div> : <div className="dashboard-loading" role="status" aria-label="Loading food budget and nutrition">
      <section className="surface"><h2>Food budget</h2><span /><span /><p className="muted">Loading your account…</p></section>
      <section className="surface"><h2>Nutrition today</h2><span /><span /><p className="muted">Loading recorded meals…</p></section>
    </div>}
    {alerts.length > 0 && <div className="reminder"><Bell size={17} /><span>{alerts[0].title}</span><Link href="/reminders">See reminders</Link></div>}
    {profile.reminder && !alerts.length && budget && budget.daily_left < 2500 &&
      <div className="reminder"><Wallet size={17} /><span>Your food allowance is tight today.</span><Link href="/budget">Review budget</Link></div>}
    {result ? <Recommendations result={result} onMeal={onMeal} /> : featured.length > 0 &&
      <section className="featured"><div className="section-heading"><div><h2>From the recipe book</h2>
        <p className="muted">Quick ideas to get you started.</p></div>
        <Link href="/recipes" className="text-button">Discover recipes <ArrowUpRight size={16} /></Link></div>
        <div className="featured-grid">{featured.map(meal => <button key={meal.id} className="feature-card" onClick={() => onMeal(meal)}>
          <span className="feature-image"><MealImage meal={meal} /></span>
          <span className="feature-title">{meal.name}<ArrowUpRight size={17} /></span>
          <span className="feature-sub"><Clock3 size={14} /> {meal.minutes} min <span>{meal.cost == null ? "Cost unavailable" : `${cash(meal.cost)} ${meal.pricing === "stale" ? "old est." : "est."}`}</span></span>
        </button>)}</div>
      </section>}
    {data && <div className="today-bottom">
      <section className="surface">
        <div className="section-heading"><h2>Recent expenses</h2><Link href="/budget" className="text-button">View all <ArrowUpRight size={15} /></Link></div>
        <ExpenseRows expenses={data.expenses.slice(0, 3)} />
      </section>

    </div>}
  </>;
}

export function Cravo() {
  const pathname = usePathname();
  const router = useRouter();
  const [viewer, setViewer] = useState<Viewer | null>(null);
  const [loading, setLoading] = useState(true);
  const [failure, setFailure] = useState("");
  const [dashboard,setDashboard] = useState<{owner:string;data:DashboardData}|null>(null);
  const [featuredState,setFeaturedState] = useState<{owner:string;city:string;meals:Meal[]}|null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [meal, setMeal] = useState<Meal | null>(null);
  const openMeal = useCallback((current: Meal) => setMeal(current), []);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [notice, setNotice] = useState("");
  const [revision, setRevision] = useState(0);
  // Cache only in this mounted signed-in workspace. Never persist private ledger data.
  const ledgerCache = useRef<{owner:string; revision:number; loadedAt:number; day:string} | null>(null);
  const ledgerFlight=useRef<{owner:string;revision:number;day:string;controller:AbortController}|null>(null);
  const featuredCache = useRef<{owner:string; city:string; day:string; loadedAt:number} | null>(null);

  const reloadViewer = useCallback(async () => {
    try {
      const incoming = await api<Viewer>("me");
      setViewer(incoming);
      return incoming;
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        ledgerFlight.current?.controller.abort();ledgerFlight.current=null;ledgerCache.current=null;featuredCache.current=null;setDashboard(null);setFeaturedState(null);setViewer(null);
        return null;
      }
      throw error;
    }
  }, []);

  useEffect(() => {
    const stop = new AbortController();
    api<Viewer>("me", "GET", undefined, stop.signal)
      .then(setViewer).catch(error => {
        if (!stop.signal.aborted && !(error instanceof ApiError && error.status === 401)) setFailure(error.message);
      }).finally(() => { if (!stop.signal.aborted) setLoading(false); });
    return () => stop.abort();
  }, []);

  const profile = viewer?.profile;
  const owner = profile ? viewer?.email : undefined;
  const data=dashboard?.owner===owner ? dashboard?.data ?? null : null;
  const needsLedger = ["/today","/","/budget","/history","/assistant"].includes(pathname) ||
    dialog?.kind === "budget" || dialog?.kind === "expense" || dialog?.kind === "edit";
  const alerts = useNoticeRefresh(owner, !needsLedger || Boolean(data), pathname === "/reminders").filter(item=>!item.read);
  // One in-flight read per account/revision/day. Switching workspace sections
  // does not throw away a valid pending request and start an identical one.
  useEffect(()=>{
    const day=indiaToday();
    const previous=ledgerFlight.current;
    if(previous && (previous.owner!==owner || previous.revision!==revision || previous.day!==day)){
      previous.controller.abort();ledgerFlight.current=null;
    }
    if(!owner || !needsLedger) return;
    const cached=ledgerCache.current;
    if(cached?.owner===owner && cached.revision===revision && cached.day===day && Date.now()-cached.loadedAt<LEDGER_TTL) return;
    if(ledgerFlight.current) return;
    const controller=new AbortController();
    const request={owner,revision,day,controller};
    ledgerFlight.current=request;
    api<DashboardData>("dashboard","GET",undefined,controller.signal).then(incoming=>{
      if(controller.signal.aborted || ledgerFlight.current!==request) return;
      ledgerCache.current={owner,revision,loadedAt:Date.now(),day:incoming.budgets.today};
      setDashboard({owner,data:incoming});setFailure("");
    }).catch(error=>{
      if(controller.signal.aborted || ledgerFlight.current!==request) return;
      if(error instanceof ApiError && error.status===401){
        ledgerFlight.current=null;ledgerCache.current=null;featuredCache.current=null;
        setDashboard(null);setFeaturedState(null);setViewer(null);
      } else setFailure(error.message);
    }).finally(()=>{if(ledgerFlight.current===request)ledgerFlight.current=null;});
  },[owner,revision,needsLedger]);

  useEffect(()=>()=>{ledgerFlight.current?.controller.abort();ledgerFlight.current=null;},[]);

  // Revalidate on return to a visible tab after the cache expires, or when the date changes.
  useEffect(()=>{
    if (!owner || !needsLedger) return;
    let lastFocusRequest = 0;
    const refresh=(focus=false)=>{
      if (document.hidden || ledgerFlight.current) return;
      const cached=ledgerCache.current;
      if (!cached || cached.owner!==owner) return;
      const dateChanged=indiaToday()!==cached.day;
      if (dateChanged || focus && Date.now()-cached.loadedAt>=LEDGER_TTL && Date.now()-lastFocusRequest>=1000) {
        lastFocusRequest=Date.now();setRevision(value=>value+1);
      }
    };
    const focus=()=>refresh(true);
    const timer=window.setInterval(()=>refresh(),60_000);
    window.addEventListener("focus",focus);
    document.addEventListener("visibilitychange",focus);
    return ()=>{window.clearInterval(timer);window.removeEventListener("focus",focus);document.removeEventListener("visibilitychange",focus);};
  },[owner,needsLedger]);

  const city=profile?.city;
  const featured=featuredState?.owner===owner && featuredState?.city===city ? featuredState?.meals ?? [] : [];
  const onToday=pathname==="/today" || pathname==="/";
  const dashboardDay=data?.budgets.today;
  useEffect(()=>{
    if (!owner || !city || !onToday || !dashboardDay) return;
    const cached=featuredCache.current;
    const day=dashboardDay;
    if (cached?.owner===owner && cached.city===city && cached.day===day && Date.now()-cached.loadedAt<FEATURED_TTL) return;
    const stop=new AbortController();
    // First paint and ledger take priority; the recipe shelf is secondary.
    const timer=window.setTimeout(()=>{
      api<Meal[]>("food/catalogue/featured","GET",undefined,stop.signal).then(meals=>{
        if (stop.signal.aborted) return;
        featuredCache.current={owner,city,day,loadedAt:Date.now()};
        // Pantry quantities are volatile; the ingredient view fetches current stock on demand.
        setFeaturedState({owner,city,meals:meals.map(meal=>({...meal,ingredients:meal.ingredients.map(part=>({...part,pantry:undefined}))}))});
      }).catch(()=>{});
    },200);
    return ()=>{window.clearTimeout(timer);stop.abort();};
  },[owner,city,onToday,dashboardDay]);

  useEffect(() => {
    if (!notice) return;
    const timeout = setTimeout(() => setNotice(""), 5200);
    return () => clearTimeout(timeout);
  }, [notice]);

  const authenticated = Boolean(viewer);
  const publicPath = ["/login", "/register", "/demo"].includes(pathname);
  useEffect(() => {
    if (loading || failure) return;
    if (authenticated && (publicPath || pathname === "/assistant")) router.replace("/today");
    if (!authenticated && !publicPath) router.replace("/login");
  }, [loading, failure, authenticated, publicPath, pathname, router]);

  async function onAccess() {
    ledgerFlight.current?.controller.abort();ledgerFlight.current=null;ledgerCache.current=null;featuredCache.current=null;setDashboard(null); setResult(null); setFeaturedState(null); setFailure("");
    // The auth redirect effect owns public pages; only onboarding launched
    // from another private destination needs its explicit "Go to Today" route.
    const incoming=await reloadViewer();
    if(incoming?.profile && !publicPath && pathname!=="/today" && pathname!=="/assistant") router.replace("/today");
  }

  function changed(message: string) {
    setRevision(value => value + 1);
    setResult(null); setDialog(null); setMeal(null); setNotice(message);
  }

  async function logout() {
    try {
      await api("auth/logout", "POST");
      ledgerFlight.current?.controller.abort();ledgerFlight.current=null;ledgerCache.current=null;featuredCache.current=null;setViewer(null); setDashboard(null); setResult(null); setFeaturedState(null); setNotice(""); setFailure("");
      router.replace("/");
    } catch (error) { setFailure(error instanceof Error ? error.message : "Could not sign out."); }
  }

  if (loading) return <main id="main" className="loading-page"><Brand /><p role="status">Opening Cravo…</p></main>;
  if (!viewer) {
    if (failure) return <main id="main" className="loading-page"><Brand /><Alert>{failure}</Alert>
      <button className="button primary" onClick={() => window.location.reload()}>Try again</button></main>;
    const mode = pathname === "/register" ? "register" : pathname === "/demo" ? "demo" : "login";
    return <Access key={mode} mode={mode} onAccess={onAccess} />;
  }
  if (!profile) return <><Onboarding identity={viewer.email} onDone={onAccess} onLogout={() => void logout()} />{failure && <Alert>{failure}</Alert>}</>;

  const current = headings[pathname];
  const today = data?.budgets.today ?? indiaToday();
  const view = current ? pathname : "/today";
  const initials = profile.name.trim().slice(0, 1).toUpperCase();
  return <ShoppingLocationProvider key={viewer.email} city={profile.city} onSaved={reloadViewer}><div className="app-shell">
    <div className="app-workspace">
      <header className="toolbar">
        <div className="toolbar-leading"><NavigationDrawer view={view} profile={profile} demo={viewer.demo} />
          <Link href="/today" className="toolbar-brand" aria-label="Cravo Today"><Brand /></Link></div>
        <div className="toolbar-date"><CalendarDays size={17} /> {dateLabel(today, {weekday:"long",day:"numeric",month:"long"})}</div>
        <div className="toolbar-context"><LocationButton toolbar /><Link href="/history" className="toolbar-activity icon-button" aria-label="Activity"><BookOpen size={18} /></Link>
          <Link href="/reminders" className="toolbar-bell icon-button" aria-label={alerts.length ? "Reminders, "+alerts.length+" unread" : "Reminders"}><Bell size={18} />{alerts.length > 0 && <i />}</Link>
          <Link className="avatar" href="/settings" aria-label="Profile settings">{initials}</Link></div>
      </header>
      <main id="main" className="content">
        {viewer.demo && <p className="demo-note"><span /> Demo account · Sample meals, expenses & location</p>}
        {current && <header className="page-head"><div><h1>{current[0]}</h1><p>{current[1]}</p></div>
          {view === "/check-in" && <Link href="/today" className="text-button">Back to Today <ArrowUpRight size={17} /></Link>}</header>}
        {failure && <div className="retry"><Alert>{failure}</Alert><button className="button secondary"
          onClick={() => setRevision(value => value + 1)}>Try again</button></div>}
        {view === "/check-in" && <CheckIn profile={profile} onResult={incoming=>{setResult(incoming);setRevision(value=>value+1);}} onMeal={openMeal} />}
        {view === "/recipes" && <Discover onMeal={openMeal} identity={viewer.email} />}
        {view === "/compare" && <CommercePage city={profile.city} usualMinutes={profile.minutes} account={viewer.email} />}
        {view === "/markets" && <MarketsPage />}
        {view === "/pantry" && <PantryPage />}
        {view === "/pantry/import" && <PantryImportPage onSaved={() => {changed("Groceries saved.");dadiCue("Your groceries are in the pantry.", "celebrate");}} />}
        {view === "/plan" && <PlanPage />}
        {view === "/reminders" && <ReminderPage identity={viewer.email} />}
        {view === "/settings" && <Settings viewer={{...viewer, profile}} onSaved={saved => {
          setViewer({...viewer, profile: saved}); setResult(null); setNotice("Preferences updated.");
        }} onLogout={() => void logout()} onDelete={() => setDialog({kind:"erase"})} />}
        {(view === "/budget" || view === "/history") && !data && !failure && <p role="status">Loading your account…</p>}
        {view === "/today" && <Today profile={profile} data={data} result={result} featured={featured} onMeal={openMeal}
          onExpense={amount => setDialog({kind:"expense",amount})} onBudget={() => setDialog({kind:"budget"})} onTarget={()=>setDialog({kind:"calorie"})} alerts={alerts} />}
        {view === "/budget" && <Link className="text-button" href="/history">Meal history <ArrowUpRight size={16} /></Link>}
        {view === "/budget" && data && <BudgetPage budgets={data.budgets} expenses={data.expenses}
          onBudget={() => setDialog({kind:"budget"})} onExpense={() => setDialog({kind:"expense"})}
          onEdit={expense => setDialog({kind:"edit",expense})} onDelete={expense => setDialog({kind:"delete",expense})} />}
        {view === "/history" && data && <HistoryPage history={data.history} expenses={data.expenses} today={today} target={profile.daily_calorie_target}
          onTarget={()=>setDialog({kind:"calorie"})} onExpense={()=>setDialog({kind:"expense"})}
          onEdit={expense=>setDialog({kind:"edit",expense})} onDelete={expense=>setDialog({kind:"delete",expense})} /> }
      </main>
    </div>
    <nav className="mobile-tabs" aria-label="Mobile navigation">{navigation.filter(item => ["/today","/recipes","/compare","/plan","/pantry"].includes(item.path)).map(({path,label,icon:Icon}) =>
      <Link href={path} key={path} aria-current={view === path ? "page" : undefined} className={view === path || path === "/today" && view === "/check-in" || path === "/pantry" && view === "/pantry/import" ? "active" : ""}>
        <Icon size={21} strokeWidth={1.8} /><span>{label}</span></Link>)}</nav>
    <LivingDadi view={view} blocked={Boolean(meal || dialog)} onMeal={openMeal}
      onExpense={amount => setDialog({kind:"expense",amount})} />
    {notice && <div className="toast" role="status"><CircleCheck size={18} />{notice}</div>}
    {meal && <RecipeDetail key={meal.id} meal={meal} identity={viewer.email} onClose={() => setMeal(null)}
      onSaved={usedPantry => {changed("Meal recorded.");dadiCue(usedPantry ? "Meal recorded and the pantry is up to date." : "Your meal is recorded.", "celebrate");}} onOpen={async id => {
        openMeal(await api<Meal>("food/catalogue/" + id));
      }} />}
    {dialog?.kind === "calorie" && <Modal title="Daily calorie target" onClose={()=>setDialog(null)}>
      <AsyncForm action={async form=>{
        const raw=String(form.get("daily_calorie_target") ?? "").trim();
        const saved=await api<Profile>("profile","PUT",{...profile,daily_calorie_target:raw ? Number(raw) : null});
        setViewer({...viewer,profile:saved});setDialog(null);setNotice("Calorie target saved.");
      }}>{busy=><>
        <p className="muted">Set your own daily tracking target. Leave it blank to track calories without a goal.</p>
        <label>Daily calorie target (kcal)<input data-initial-focus name="daily_calorie_target" type="number" min={1} max={20000} step={1} inputMode="numeric" defaultValue={profile.daily_calorie_target ?? ""} placeholder="No target" /></label>
        <div className="form-actions"><button className="button secondary" type="button" disabled={busy} onClick={()=>setDialog(null)}>Cancel</button><button className="button primary" disabled={busy}><CircleCheck size={17} />{busy?"Saving…":"Save target"}</button></div>
      </>}</AsyncForm></Modal>}
    {dialog?.kind === "budget" && <Modal title="Set a food budget" onClose={() => setDialog(null)}>
      {data ? <BudgetForm today={today} active={data.budgets.active} onSaved={() => changed("Food budget saved.")} /> : <p role="status">Loading budget…</p>}</Modal>}
    {(dialog?.kind === "expense" || dialog?.kind === "edit") && <Modal title={dialog.kind === "edit" ? "Edit expense" : "Record an expense"} onClose={() => setDialog(null)}>
      {!data ? <p role="status">Loading budget…</p> : !data.budgets.periods.length && <p className="muted">Set a budget covering this date first. <button className="text-button" onClick={() => setDialog({kind:"budget"})}>Set budget</button></p>}
      <ExpenseForm expense={dialog.kind === "edit" ? dialog.expense : undefined} suggested={dialog.kind === "expense" ? dialog.amount : undefined} today={today}
        onSaved={() => changed("Expense saved.")} /></Modal>}
    {dialog?.kind === "delete" && <Modal title="Delete expense?" onClose={() => setDialog(null)}>
      <p>Remove {dialog.expense.label} ({cash(dialog.expense.amount)}) from this budget.</p>
      <AsyncForm action={async () => { await api("expenses/" + dialog.expense.id, "DELETE"); changed("Expense deleted."); }}>
        {busy => <button className="button danger-button" disabled={busy}>{busy ? "Deleting…" : "Delete expense"}</button>}
      </AsyncForm></Modal>}
    {dialog?.kind === "erase" && <Modal title="Permanently delete account?" onClose={() => setDialog(null)}>
      <p>This removes your profile, meal history, budgets and expenses.</p>
      <AsyncForm action={async () => { await api("me", "DELETE"); setDialog(null); await logout(); }}>
        {busy => <button className="button danger-button" disabled={busy}>{busy ? "Deleting…" : "Delete my account"}</button>}
      </AsyncForm></Modal>}
  </div></ShoppingLocationProvider>;
}
