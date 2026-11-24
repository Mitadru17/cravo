import { ArrowRight, ArrowUpRight, ChefHat, Wallet } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { Brand } from "../components/brand";

export default function Landing() {
  return <main id="main" className="landing">
    <header className="landing-nav"><Link href="/" aria-label="Cravo home"><Brand /></Link>
      <div><Link className="text-button" href="/login">Sign in</Link><Link className="button primary" href="/register">Get started <ArrowUpRight size={16} /></Link></div>
    </header>
    <section className="landing-main" data-enter>
      <div className="landing-copy">
        <h1>Good food.<br /><em>Within reach.</em></h1>
        <p>Find meals you can make with the time, tools and money you have today.</p>
        <div className="landing-actions"><Link className="button primary" href="/register">Plan my next meal <ArrowRight size={18} /></Link>
          <Link className="button secondary" href="/demo">Try the demo</Link></div>
        <div className="landing-features"><span><ChefHat size={17} /> Easy Indian meals</span><span><Wallet size={17} /> A food budget in ₹</span></div>
      </div>
      <div className="landing-photo"><Image src="/food/thali.webp" fill sizes="(max-width: 780px) 100vw, 52vw"
        alt="A home-style Indian thali with dal, rice and green beans" preload />
        <div className="photo-note"><ChefHat size={20} /><span><strong>Built for everyday kitchens</strong><small>Even if all you have is a kettle.</small></span></div>
      </div>
    </section>
  </main>;
}
