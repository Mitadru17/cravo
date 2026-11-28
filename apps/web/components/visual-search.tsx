"use client";

import { ArrowRight, Search, Store } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { Alert, Modal } from "./common";
import { api } from "./data";
import { FoodImage } from "./food-image";

export type SearchChoice = {
  id: string; name: string; image?: string | null; category?: string | null;
  kind?: "ingredient" | "product"; brand?: string; pack?: string; detail?: string;
  cuisine?: string | null; minutes?: number | null; search?: string;
};
type Scope = "recipes" | "saved" | "ingredients" | "groceries" | "dishes" | "shops";

export function SearchField({ label, value, onChange, placeholder, autoFocus = false }: {
  label: string; value: string; onChange: (value: string) => void; placeholder?: string; autoFocus?: boolean;
}) {
  const id = useId();
  return <label className="visual-search-field" htmlFor={id}><Search size={21} aria-hidden />
    <span className="sr-only">{label}</span>
    <input id={id} data-initial-focus={autoFocus ? "" : undefined} type="search" maxLength={100} value={value}
      onChange={event => onChange(event.target.value)} placeholder={placeholder || label} />
  </label>;
}

export function PhotoChoice({ item, ingredient, shop, onPick }: {item:SearchChoice; ingredient?:boolean; shop?:boolean; onPick:()=>void}) {
  const detail = item.detail || [item.brand, item.pack, item.cuisine || item.category,
    item.minutes != null ? item.minutes + " min" : null].filter(Boolean).join(" · ");
  return <button type="button" className="photo-choice" onClick={onPick}>
    {shop ? <span className="shop-choice-icon"><Store size={27} aria-hidden /></span> : <FoodImage food={item} ingredient={ingredient || !!item.kind} />}
    <span><strong>{item.name}</strong>{detail && <small>{detail}</small>}</span>
    <ArrowRight size={17} aria-hidden />
  </button>;
}

const normalize = (term: string) => term.toLowerCase().replace(/\b(?:biriyani|briyani)\b/g,"biryani").trim();
const dishStarters: SearchChoice[] = [
  {id:"chicken-biryani",name:"Chicken biryani",image:"/food/chicken-biryani.webp",category:"Rice dishes"},
  {id:"palak-paneer",name:"Palak paneer",image:"/food/palak-paneer.webp",category:"Curries"},
  {id:"plain-dosa",name:"Plain dosa",image:"/food/plain-dosa.webp",category:"South Indian"},
  {id:"chana-masala",name:"Chana masala",image:"/food/chana-masala.webp",category:"Curries"},
];

export function VisualSearch({ scope, label, value = "", placeholder, choices, filters = "",
  disabled = false, onPick, onSearch }: {
  scope: Scope; label: string; value?: string; placeholder?: string; choices?: SearchChoice[];
  filters?: string; disabled?: boolean; onPick?: (item: SearchChoice) => void; onSearch?: (term: string) => void;
}) {
  const [open,setOpen] = useState(false);
  return <><button type="button" className="visual-search-trigger" aria-haspopup="dialog" aria-label={label}
    disabled={disabled} onClick={() => setOpen(true)}>
    <Search size={21} aria-hidden /><span>{value || placeholder || label}</span>
  </button>
  {open && <SearchDialog scope={scope} label={label} initial={value} choices={choices} filters={filters}
    onClose={() => setOpen(false)}
    onPick={onPick ? item => {setOpen(false);onPick(item);} : undefined}
    onSearch={onSearch ? term => {setOpen(false);onSearch(term);} : undefined} />}
  </>;
}

function SearchDialog({scope,label,initial,choices,filters,onClose,onPick,onSearch}: {
  scope:Scope; label:string; initial:string; choices?:SearchChoice[]; filters:string;
  onClose:()=>void; onPick?:(item:SearchChoice)=>void; onSearch?:(term:string)=>void;
}) {
  const [query,setQuery] = useState(initial);
  const [results,setResults] = useState<{term:string;items:SearchChoice[];error?:string}>();
  const term = normalize(query);
  const ingredient = scope === "ingredients" || scope === "groceries";
  useEffect(() => {
    if (choices) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      const params = new URLSearchParams(filters);
      params.set("q",term);
      params.set("limit","12");
      try {
        let items: SearchChoice[];
        if (scope === "groceries") {
          const result = await api<{ingredients:SearchChoice[]; products:SearchChoice[]}>(
            "food/graph/search?" + params,"GET",undefined,controller.signal);
          items = [...result.ingredients.slice(0,term ? 7 : 12), ...result.products.slice(0,5)];
        } else {
          params.set("scope", scope === "ingredients" || scope === "saved" ? scope : "local");
          const result = await api<{items:SearchChoice[]}>("food/catalogue?" + params,"GET",undefined,controller.signal);
          items = result.items;
        }
        if (!controller.signal.aborted) setResults({term,items});
      } catch {
        if (!controller.signal.aborted) setResults({term,items:[],error:"Suggestions are temporarily unavailable."});
      }
    }, term ? 180 : 0);
    return () => {window.clearTimeout(timer);controller.abort();};
  }, [choices, filters, scope, term]);

  const current = results?.term === term ? results : undefined;
  const local = (choices ?? (scope === "dishes" ? dishStarters : [])).filter(item =>
    term.split(/\s+/).every(word => normalize(item.search || item.name).includes(word)));
  const items = [...new Map([...(current?.items ?? []), ...local].map(item => [item.id,item])).values()].slice(0,12);
  function choose(item: SearchChoice) {
    if (onPick) onPick(item);
    else onSearch?.((item.kind === "product" ? [item.name,item.pack].filter(Boolean).join(" ") :
      ingredient ? item.name.replace(/\s*\([^()]+\)$/, "") : item.name).slice(0,80));
  }
  function submit() {
    if (onSearch) onSearch(query.trim());
    else if (items.length) choose(items[0]);
  }
  return <Modal title={label} onClose={onClose} wide variant="visual-search-dialog">
    <div className="visual-search-controls" onKeyDown={event => {
      if (event.key === "Enter" && event.target instanceof HTMLInputElement) {
        event.preventDefault(); submit();
      }
    }}>
      <SearchField label={label} value={query} onChange={setQuery} autoFocus />
      {onSearch && <button type="button" className="button primary" onClick={submit} disabled={term.length === 1}>Show results <ArrowRight size={17} /></button>}
    </div>
    {current?.error && <Alert>{current.error}</Alert>}
    {items.length > 0 ? <div className="photo-options" aria-label="Suggestions">
      {items.map(item => <PhotoChoice key={item.id} item={item} ingredient={ingredient} shop={scope === "shops"} onPick={() => choose(item)} />)}
    </div> : !current && !choices ? <p role="status">Finding matches…</p> :
      !current?.error && <p role="status">No matching suggestions. Try another spelling or a shorter name.</p>}
  </Modal>;
}
