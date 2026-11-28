"use client";

import { ArrowLeft, ArrowRight, Barcode, Search } from "lucide-react";
import { useEffect, useState } from "react";
import { Alert, Blank, Modal } from "./common";
import { api, cash, dateLabel, type Nutrients } from "./data";
import { FoodImage } from "./food-image";
import { PhotoChoice, SearchField } from "./visual-search";

export type GraphItem = {
  id: string; kind: "ingredient" | "product"; name: string; category: string; image?: string | null;
  brand?: string; pack?: string; quantity?: number | null; unit?: "g" | "ml" | "each" | null;
  barcode?: string; ingredient_id?: string | null; pantry?: number; nutrients?: Partial<Nutrients>;
  source?: string; source_url?: string; allergens?: string[]; ingredients_text?: string; region?: string | null;
  price?: { paise_per_kg: number; city: string; observed_on: string; stale: boolean } | null;
};
type SearchPage = { ingredients: GraphItem[]; products: GraphItem[]; next_offset: number | null; total: number };

type PickerProps = {
  onPick: (item: GraphItem) => void; initial?: string; onCustom?: (name: string) => void; allowProducts?: boolean;
};

export function ProductSearch(props: PickerProps) {
  const [open,setOpen] = useState(false);
  const label = props.allowProducts === false ? "Find an ingredient" : "Find an ingredient or product";
  return <><button type="button" className="visual-search-trigger" aria-haspopup="dialog" onClick={() => setOpen(true)}><Search size={21} /> {props.initial || label}</button>
    {open && <Modal title={label} onClose={() => setOpen(false)} wide variant="visual-search-dialog">
      <ProductPicker {...props} onPick={item => {setOpen(false);props.onPick(item);}}
        onCustom={props.onCustom ? name => {setOpen(false);props.onCustom?.(name);} : undefined} />
    </Modal>}</>;
}

function ProductPicker({ onPick, initial = "", onCustom, allowProducts = true }: PickerProps) {
  const [query, setQuery] = useState(initial);
  const [remotePage, setPage] = useState<{key:string;value:SearchPage}>();
  const [offset, setOffset] = useState(0);
  const [more, setMore] = useState<GraphItem[]>([]);
  const [error, setError] = useState("");
  const [provider, setProvider] = useState(false);
  const [busy, setBusy] = useState(false);
  const term = query.trim();
  const searchKey = offset + ":" + term;
  const page = remotePage?.key === searchKey ? remotePage.value : undefined;
  useEffect(() => {
    const abort = new AbortController();
    const timer = window.setTimeout(() => {
      setError(""); setMore([]); setProvider(false); setBusy(false);
      api<SearchPage>("food/graph/search?" + new URLSearchParams({q:term,offset:String(offset)}), "GET", undefined, abort.signal)
        .then(value => setPage({key:searchKey,value}))
        .catch(error => { if (!abort.signal.aborted) setError(error.message); });
    }, 160);
    return () => { window.clearTimeout(timer); abort.abort(); };
  }, [term, offset, searchKey]);

  async function external() {
    setError(""); setBusy(true);
    try {
      setMore(await api<GraphItem[]>("food/graph/products?q=" + encodeURIComponent(term)));
      setProvider(true);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Product search is temporarily unavailable.");
    } finally { setBusy(false); }
  }

  const products = allowProducts ? [...new Map([...(page?.products ?? []), ...more].map(item => [item.id, item])).values()] : [];
  const items = [...(page?.ingredients ?? []), ...products];
  return <section className="food-picker" aria-label="Food search">
    <SearchField label={allowProducts ? "Find an ingredient or product" : "Find an ingredient"} value={query}
      onChange={value => {setQuery(value);setOffset(0);}} placeholder="Search paneer, atta, tamatar…" autoFocus />
    {error && <Alert>{error}</Alert>}
    {!page && !error && <div className="picker-skeleton" role="status" aria-label="Finding foods" />}
    {items.length > 0 && <div className="photo-options">{items.map(item =>
      <PhotoChoice key={item.kind + item.id} item={{...item,detail:[item.brand,item.pack,item.region,
        item.pantry ? `${item.pantry} g in pantry` : null,
        item.price ? `${cash(item.price.paise_per_kg)}/kg reference` : item.source].filter(Boolean).join(" · ")}}
        onPick={() => onPick(item)} />)}</div>}
    {page && !items.length && <Blank title="No local matches">Try a regional name or a shorter spelling.</Blank>}
    {provider && !products.length && <p className="muted" role="status">No packaged products matched this search.</p>}
    <div className="form-actions">
      {allowProducts && term.length >= 3 && <button type="button" className="button secondary" disabled={busy} onClick={() => void external()}><Barcode size={17} /> {busy ? "Searching…" : "Search packaged products"}</button>}
      {(offset > 0 || page?.next_offset != null) && <nav className="picker-pages" aria-label="Ingredient picker pages">
        <button className="icon-button" type="button" aria-label="Previous ingredients page" onClick={() => setOffset(offset - 12)} disabled={offset === 0}><ArrowLeft size={17} /></button>
        <span>Page {offset/12 + 1}{page?.total ? " of " + Math.ceil(page.total/12) : ""}</span>
        <button className="icon-button" type="button" aria-label="Next ingredients page" onClick={() => setOffset(offset + 12)} disabled={page?.next_offset == null}><ArrowRight size={17} /></button>
      </nav>}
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
