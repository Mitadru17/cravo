"use client";

import { ArrowUpRight, ShoppingBasket } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Blank, AsyncForm, Modal } from "./common";
import { api, cash, dateLabel } from "./data";
import { VisualSearch } from "./visual-search";
import { FoodImage } from "./food-image";
import { ProductFacts, ProductSearch, type GraphItem } from "./food-picker";
import type { Context } from "./phase3-data";

type Offer = {
  id: string; title: string; vendor: string; pack: string; price: number | null; paise_per_kg: number | null;
  available: boolean | null; fresh: boolean; observed_at: string; source: string; url: string | null;
};

function RegionalOffers({ term }: { term: string }) {
  const [pin, setPin] = useState<string>();
  const [search,setSearch] = useState(term.slice(0,80));
  const [offers, setOffers] = useState<Offer[]>();
  useEffect(() => {
    const abort = new AbortController();
    api<Context>("food/context", "GET", undefined, abort.signal).then(context => setPin(context.pincode))
      .catch(() => { if (!abort.signal.aborted) setPin(""); });
    return () => abort.abort();
  }, []);
  return <section className="product-offers">
    <h3><ShoppingBasket size={17} /> Grocery listings near you</h3>
    <p className="muted">Compare dated pack prices and stock. Retailer checkout may add fees or minimums.</p>
    {pin === "" && <Link href="/settings" className="text-button">Set a pincode <ArrowUpRight size={15} /></Link>}
    {!!pin && <AsyncForm action={async () => {
      setOffers(await api<Offer[]>("food/graph/local-offers?q=" + encodeURIComponent(search)));
    }}>{busy => <>
      <VisualSearch scope="groceries" label="Search local grocery packs" value={search} onSearch={value => setSearch(value.slice(0,80))} />
      <button className="button primary" disabled={busy || search.length < 2}>{busy ? "Checking listings…" : "Look up local packs"}</button>
    </>}</AsyncForm>}
    {offers && (offers.length ? <ul className="work-rows">{[...offers].sort((a, b) =>
      Number(b.fresh && b.available === true) - Number(a.fresh && a.available === true) ||
      (a.paise_per_kg ?? Infinity) - (b.paise_per_kg ?? Infinity)
    ).map((offer, index) => <li key={offer.id + index} className="public-price-row">
      <FoodImage food={{name:offer.title}} ingredient /><span><strong>{offer.title}</strong><small>{offer.vendor} · {offer.pack || "Size unknown"} · {dateLabel(offer.observed_at)}
        {offer.fresh ? "" : " · Older reading"} · {offer.available === null ? "Stock unknown" : offer.available ? "Observed in stock" : "Observed out of stock"}</small>
        <small>{offer.source}</small></span>
      <span>{offer.price === null ? "Price unknown" : cash(offer.price)}{offer.paise_per_kg != null && <small>{cash(offer.paise_per_kg)}/kg</small>}</span>
      {offer.url && <a className="text-button" href={offer.url} target="_blank" rel="noreferrer">View listing <ArrowUpRight size={14} /></a>}
    </li>)}</ul> : <Blank title="No observations for this pincode" />)}
  </section>;
}

export function DiscoverProducts({ initial }: { initial: string }) {
  const [item, setItem] = useState<GraphItem>();
  async function open(choice: GraphItem) {
    setItem(choice);
    if (choice.barcode) {
      try {
        const detail = await api<GraphItem>("food/graph/barcode/" + choice.barcode);
        setItem(current => current?.id === choice.id ? detail : current);
      } catch { /* Keep the available product metadata when enrichment fails. */ }
    }
  }
  return <section className="surface">
    <h2>Ingredients and packaged groceries</h2>
    <ProductSearch initial={initial} onPick={choice => void open(choice)} />
    {item && <Modal title={item.name} onClose={() => setItem(undefined)} wide>
      <ProductFacts item={item} />
      <RegionalOffers key={item.id} term={[item.brand, item.name.split(" (")[0]].filter(Boolean).join(" ")} />
      <Link href={item.barcode ? "/pantry/import?method=barcode&code=" + item.barcode : "/pantry/import?method=manual&q=" + encodeURIComponent(item.name)} className="text-button">Add to pantry <ArrowUpRight size={15} /></Link>
    </Modal>}
  </section>;
}
