import { ArrowRight, ArrowUpRight, ChefHat, Clock3, CookingPot, Leaf, ShoppingBasket, Wallet } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { Brand } from "../components/brand";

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
  return <main id="main" className="landing">
    <header className="landing-nav"><Link href="/" aria-label="Cravo home"><Brand /></Link>
      <div><Link className="text-button" href="/login">Sign in</Link><Link className="button primary" href="/register">Get started <ArrowUpRight size={16} /></Link></div>
    </header>
    <section className="landing-main" data-enter aria-labelledby="landing-title">
      <div className="landing-copy">
        <span className="landing-kicker"><span aria-hidden="true" /> The everyday Indian food companion</span>
        <h1 id="landing-title">Good food.<br /><em>Within reach.</em></h1>
        <p>Decide what to eat today, without losing track of your budget, nutrition or the time you have to cook.</p>
        <div className="landing-actions"><Link className="button primary" href="/register">Plan my next meal <ArrowRight size={18} /></Link>
          <Link className="button secondary" href="/demo">Try the demo</Link></div>
        <div className="landing-features"><span><ChefHat size={18} /> Easy Indian meals</span><span><Wallet size={18} /> A food budget in ₹</span><span><Clock3 size={18} /> Your time, your kitchen</span></div>
      </div>
      <div className="landing-photo"><Image src="/food/thali.webp" fill sizes="(max-width: 780px) 100vw, 52vw"
        alt="A home-style Indian thali with dal, rice and green beans" preload unoptimized />
        <div className="landing-photo-caption"><span>THE CRAVO KITCHEN</span><small>Good food begins at home.</small></div>
        <div className="photo-note"><ChefHat size={22} /><span><strong>Built for everyday kitchens</strong><small>Even if all you have is a kettle.</small></span></div>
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
        <h2 id="menu-title">Real ideas for everyday meals.</h2></div><Link className="text-button" href="/register">Find your meal matches <ArrowUpRight size={18} /></Link></div>
      <div className="landing-dishes">{dishes.map(dish => <article key={dish.name}>
        <div className="landing-dish-image"><Image src={dish.image} fill sizes="(max-width: 590px) 90vw, 30vw" alt="" unoptimized /></div>
        <div className="landing-dish-copy"><h3>{dish.name}</h3><small>{dish.note}</small></div>
      </article>)}</div>
    </section>
    <footer className="landing-footer"><Brand /><p>Plan, cook and spend with confidence.</p><Link className="text-button" href="/photo-credits">Photo credits <ArrowUpRight size={15} /></Link></footer>
  </main>;
}
