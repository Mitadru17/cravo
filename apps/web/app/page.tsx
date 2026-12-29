"use client";

import { ArrowRight, ArrowUpRight, ChefHat, Clock3, CookingPot, Leaf, ShoppingBasket, Wallet, ChevronDown, LogOut, UserRound } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { Brand } from "../components/brand";
import { useEffect, useRef, useState } from "react";
import { api, ApiError, type Viewer } from "../components/data";

const steps = [
  { number: "01", icon: Wallet, title: "Start with what you have.", description: "Set a food budget, dietary preferences, available ingredients and the equipment in your kitchen." },
  { number: "02", icon: CookingPot, title: "Find a meal that fits.", description: "Get practical suggestions with estimated cost, preparation time and nutrition, then compare cooking or ordering." },
  { number: "03", icon: Leaf, title: "Make it a habit.", description: "Plan ahead, track your pantry and keep a record of the meals and expenses you confirm." },
];

const dishes = [
  { name: "Banana kettle oats", image: "/food/banana-kettle-oats.webp", note: "Simple morning staples" },
  { name: "Masoor dal and rice", image: "/food/masoor-dal-and-rice.webp", note: "Home-style comfort" },
  { name: "Lemon chana chaat", image: "/food/lemon-chana-chaat.webp", note: "Easy pantry favourites" },
];

export default function Landing() {
  const [viewer, setViewer] = useState<Viewer | null | undefined>(undefined);
  const [statusError, setStatusError] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [logoutError, setLogoutError] = useState("");
  const accountMenu = useRef<HTMLDetailsElement>(null);
  const accountTrigger = useRef<HTMLElement>(null);
  const sessionRequest = useRef<AbortController | null>(null);
  useEffect(() => {
    const refresh = () => {
      sessionRequest.current?.abort();
      const current = new AbortController();
      sessionRequest.current = current;
      api<Viewer>("me", "GET", undefined, current.signal)
        .then(value => {if (!current.signal.aborted) {setViewer(value);setStatusError(false);}})
        .catch(error => {
          if (current.signal.aborted) return;
          if (error instanceof ApiError && error.status === 401) {setViewer(null);setStatusError(false);}
          else {setViewer(undefined);setStatusError(true);}
        });
    };
    refresh();
    window.addEventListener("pageshow", refresh);
    return () => {sessionRequest.current?.abort();window.removeEventListener("pageshow", refresh);};
  }, []);

  async function signOut() {
    sessionRequest.current?.abort();setSigningOut(true);setLogoutError("");
    try {
      await api("auth/logout", "POST");
      accountMenu.current?.removeAttribute("open");
      setViewer(null);
    } catch (error) {setLogoutError(error instanceof Error ? error.message : "Could not sign out.");}
    finally {setSigningOut(false);}
  }
  const name = viewer?.profile?.name?.trim() || (viewer?.demo ? "Demo account" : viewer?.email || "");
  return <main id="main" className="landing">
    <header className="landing-nav"><Link href="/" aria-label="Cravo home"><Brand /></Link>
      <div className="landing-account-area">
        {viewer ? <details ref={accountMenu} className="landing-account" onKeyDown={event => {
          if (event.key === "Escape") {accountMenu.current?.removeAttribute("open");accountTrigger.current?.focus();}
        }}>
          <summary ref={accountTrigger} className="button secondary" aria-label="Account menu">
            <span className="landing-account-avatar">{name.charAt(0).toUpperCase() || <UserRound size={16} />}</span>
            <span className="landing-account-name">{name}</span><ChevronDown size={17} />
          </summary>
          <div className="landing-account-menu">
            <strong>{name}</strong><small>{viewer.demo ? "Demo account" : viewer.email}</small>
            <Link className="button primary" href="/today">Go to Dashboard <ArrowUpRight size={16} /></Link>
            <button className="button secondary" type="button" disabled={signingOut} onClick={() => void signOut()}><LogOut size={16} /> {signingOut ? "Signing out…" : "Sign out"}</button>
            {logoutError && <p role="alert">{logoutError}</p>}
          </div>
        </details> : viewer === null ? <>
          <Link className="text-button" href="/login">Sign in</Link><Link className="button primary" href="/register">Get started <ArrowUpRight size={16} /></Link>
        </> : statusError ? <button className="text-button" onClick={() => window.location.reload()}>Retry account check</button>
          : <span className="landing-account-check" role="status">Checking account…</span>}
      </div>
    </header>
    <section className="landing-main" data-enter aria-labelledby="landing-title">
      <div className="landing-copy">
        <span className="landing-kicker"><span aria-hidden="true" /> The everyday Indian food companion</span>
        <h1 id="landing-title">Good food.<br /><em>Within reach.</em></h1>
        <p>Decide what to eat today, without losing track of your budget, nutrition or the time you have to cook.</p>
        <div className="landing-actions">{viewer ? <Link className="button primary" href="/today">Go to Dashboard <ArrowRight size={18} /></Link>
          : viewer === null ? <><Link className="button primary" href="/register">Plan my next meal <ArrowRight size={18} /></Link>
          <Link className="button secondary" href="/demo">Try the demo</Link></> : <Link className="button secondary" href="/today">Open Cravo <ArrowRight size={18} /></Link>}</div>
        <div className="landing-features"><span><ChefHat size={18} /> Easy Indian meals</span><span><Wallet size={18} /> A food budget in ₹</span><span><Clock3 size={18} /> Your time, your kitchen</span></div>
      </div>
      <div className="landing-photo" aria-label="A glimpse of the Cravo kitchen">
        <figure className="landing-ticket landing-ticket-main">
          <div className="landing-ticket-label"><ChefHat size={16} /> THE CRAVO KITCHEN</div>
          <div className="landing-ticket-photo"><Image src="/food/thali.webp" fill sizes="(max-width: 780px) 46vw, 28vw"
            alt="A home-style Indian thali with dal, rice and green beans" preload unoptimized /></div>
          <figcaption><strong>Cook what you love.</strong><small>Good food begins at home.</small></figcaption>
        </figure>
        <figure className="landing-ticket landing-ticket-side">
          <div className="landing-ticket-label"><Wallet size={16} /> YOUR FOOD BUDGET</div>
          <div className="landing-ticket-photo"><Image src="/food/lemon-chana-chaat.webp" fill sizes="(max-width: 780px) 42vw, 23vw"
            alt="Lemon chana chaat, an example of a pantry-friendly meal" unoptimized /></div>
          <figcaption><strong>Spend on your terms.</strong><small>Even with a simple kitchen.</small></figcaption>
        </figure>
        <div className="landing-photo-badge"><CookingPot size={17} /> Make it work for you.</div>
      </div>
    </section>
    <section className="landing-journey" aria-labelledby="journey-title">
      <div className="landing-section-head"><div><span className="landing-kicker">From craving to a plan</span>
        <h2 id="journey-title">Three small steps to a better food day.</h2></div>
        <p>Cravo helps you make a decision, not just browse a list of recipes.</p></div>
      <ol className="landing-steps">{steps.map(({number, icon: Icon, title, description}) => <li key={number}>
        <div className="landing-step-top"><span><Icon size={24} aria-hidden="true" /></span><small>{number} / 03</small></div>
        <h3>{title}</h3><p>{description}</p>
      </li>)}</ol>
    </section>
    <section className="landing-menu" aria-labelledby="menu-title">
      <div className="landing-section-head"><div><span className="landing-kicker"><ShoppingBasket size={16} /> Familiar ingredients, fresh possibilities</span>
        <h2 id="menu-title">Real ideas for everyday meals.</h2></div><Link className="text-button" href={viewer === null ? "/register" : "/recipes"}>Find your meal matches <ArrowUpRight size={18} /></Link></div>
      <div className="landing-dishes">{dishes.map(dish => <article key={dish.name}>
        <div className="landing-dish-image"><Image src={dish.image} fill sizes="(max-width: 590px) 90vw, 30vw" alt="" unoptimized /></div>
        <div className="landing-dish-copy"><h3>{dish.name}</h3><small>{dish.note}</small></div>
      </article>)}</div>
    </section>
    <footer className="landing-footer"><Brand /><p>Plan, cook and spend with confidence.</p><Link className="text-button" href="/photo-credits">Photo credits <ArrowUpRight size={15} /></Link></footer>
  </main>;
}
