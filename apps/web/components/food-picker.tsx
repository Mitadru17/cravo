"use client";

import { ArrowRight, Barcode, Search } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { Alert, Blank } from "./common";
import { api, cash, dateLabel, type Nutrients } from "./data";
import { FoodImage } from "./discover";

export type GraphItem = {
  id: string; kind: "ingredient" | "product"; name: string; category: string; image?: string | null;
  brand?: string; pack?: string; quantity?: number | null; unit?: "g" | "ml" | "each" | null;
  barcode?: string; ingredient_id?: string | null; pantry?: number; nutrients?: Partial<Nutrients>;
  source?: string; source_url?: string; allergens?: string[]; ingredients_text?: string; region?: string | null;
  price?: { paise_per_kg: number; city: string; observed_on: string; stale: boolean } | null;
};
type SearchPage = { ingredients: GraphItem[]; products: GraphItem[]; next_offset: number | null };

export function ProductSearch({ onPick, initial = "", onCustom, allowProducts = true }: {
  onPick: (item: GraphItem) => void; initial?: string; onCustom?: (name: string) => void; allowProducts?: boolean;
}) {
  const [query, setQuery] = useState(initial);
  const [page, setPage] = useState<SearchPage>();
  const [more, setMore] = useState<GraphItem[]>([]);
  const [error, setError] = useState("");
  const [provider, setProvider] = useState(false);
  const [busy, setBusy] = useState(false);
  const searchId = useId();
  const term = query.trim();
  useEffect(() => {
    const abort = new AbortController();
    const timer = window.setTimeout(() => {
      setError(""); setMore([]); setProvider(false); setBusy(false);
      api<SearchPage>("food/graph/search?q=" + encodeURIComponent(term), "GET", undefined, abort.signal).then(setPage)
        .catch(error => { if (!abort.signal.aborted) setError(error.message); });
    }, 160);
    return () => { window.clearTimeout(timer); abort.abort(); };
  }, [term]);

  async function external() {
    setError(""); setBusy(true);
    try {
      setMore(await api<GraphItem[]>("food/graph/products?q=" + encodeURIComponent(term)));
      setProvider(true);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Product search is temporarily unavailable.");
    } finally { setBusy(false); }
  }

  async function moreLocal() {
    if (!page || page.next_offset === null) return;
    setError(""); setBusy(true);
    try {
      const next = await api<SearchPage>("food/graph/search?q=" + encodeURIComponent(term) + "&offset=" + page.next_offset);
      setPage({ ...page, next_offset: next.next_offset, ingredients: [...page.ingredients, ...next.ingredients] });
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not load more foods.");
    } finally { setBusy(false); }
  }
  const products = allowProducts ? [...new Map([...(page?.products ?? []), ...more].map(item => [item.id, item])).values()] : [];
  const items = [...(page?.ingredients ?? []), ...products];
  return <section className="food-picker" aria-label="Food search">
    <label className="search" htmlFor={searchId}><Search size={18} /><span className="sr-only">Find an ingredient or product</span>
      <input id={searchId} type="search" value={query} maxLength={100} onChange={event => setQuery(event.target.value)}
        placeholder="Search paneer, atta, tamatar…" /></label>
    {error && <Alert>{error}</Alert>}
    {!page && !error && <div className="picker-skeleton" role="status" aria-label="Finding foods" />}
    {items.length > 0 && <div className="food-picker-list">{items.map(item =>
      <button type="button" key={item.kind + item.id} className="picker-row" onClick={() => onPick(item)}>
        <FoodImage food={item} ingredient />
        <span><strong>{item.name}</strong>
          <small>{[item.brand, item.pack, item.region || (item.kind === "product" ? item.source : null),
            item.pantry ? `${item.pantry} g in pantry` : null].filter(Boolean).join(" · ")}</small>
          <small>{item.price ? `${cash(item.price.paise_per_kg)}/kg · ${item.price.city} ${item.price.stale ? "older estimate" : "estimate"}` : item.nutrients?.protein != null ? `${item.nutrients.protein} g protein / 100 g` : null}</small>
        </span><ArrowRight size={15} />
      </button>)}</div>}
    {page && !items.length && <Blank title="No local matches">Try a regional name or a shorter spelling.</Blank>}
    {provider && !products.length && <p className="muted" role="status">No packaged products matched this search.</p>}
    <div className="form-actions">
      {allowProducts && term.length >= 3 && <button type="button" className="button secondary" disabled={busy} onClick={() => void external()}><Barcode size={17} /> {busy ? "Searching…" : "Search packaged products"}</button>}
      {page?.next_offset != null && <button type="button" className="button secondary" disabled={busy} onClick={() => void moreLocal()}>More ingredients</button>}
      {onCustom && term && <button type="button" className="text-button" onClick={() => onCustom(term)}>Add “{term}” as a custom food <ArrowRight size={15} /></button>}
    </div>
  </section>;
}

export function ProductFacts({ item }: { item: GraphItem }) {
  return <div className="product-facts">
    <FoodImage food={item} ingredient />
    <div><strong>{item.name}</strong>
      <p>{[item.brand, item.pack, item.region].filter(Boolean).join(" · ")}</p>
      {item.barcode && <p>GTIN {item.barcode}</p>}
      {item.price && <p>{cash(item.price.paise_per_kg)} / kg · {item.price.stale ? "Older city estimate" : "City estimate"} · {dateLabel(item.price.observed_on)}</p>}
      {item.allergens?.length ? <p>Listed allergens · {item.allergens.join(", ")}. Check the pack for current information.</p> : null}
      {item.ingredients_text && <details><summary>Ingredients from the product database</summary><p>{item.ingredients_text}</p></details>}
      {item.source_url && <a className="text-button" href={item.source_url} target="_blank" rel="noreferrer">{item.source}</a>}
    </div>
  </div>;
}
