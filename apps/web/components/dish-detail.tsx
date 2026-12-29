"use client";

import { ArrowRight, CookingPot, GitCompareArrows, List, Utensils } from "lucide-react";
import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { api, cash, dateLabel } from "./data";
import { FoodImage } from "./food-image";

const steps = [
  ["overview","Overview",Utensils], ["ingredients","Ingredients",List],
  ["value","Cook vs order",GitCompareArrows], ["method","Cooking",CookingPot],
] as const;
export type DishStep = typeof steps[number][0];

export function DishSteps({step,onStep}: {step:DishStep; onStep:(tab:DishStep)=>void}) {
  return <nav className="dish-steps" aria-label="Dish details">
    {steps.map(([id,label,Icon]) => <button key={id} type="button" aria-current={step === id ? "step" : undefined}
      onClick={() => onStep(id)}><Icon size={18} aria-hidden />{label}</button>)}
  </nav>;
}

export function FoodPriceLink({name,onLeave}: {name:string; onLeave?:()=>void}) {
  return <Link className="button primary" onClick={onLeave} href={{pathname:"/compare",query:{mode:"prepared",q:name.slice(0,80)}}}>
    Search food prices <ArrowRight size={17} />
  </Link>;
}

type MenuPrice = { title:string; price:number; vendor:string; checkout?:number|null; area?:string; restaurant?:string;
  evidence?:{restaurant?:string}; quantity?:number; source?:string; checked_at?:string; observed_at?:string; fresh?:boolean; image?:string|null; url?:string|null };

export function DishValue({name, cookCost, servings = 1, onLeave, children}: {
  name:string; cookCost:number|null; servings?:number; onLeave?:()=>void; children?:ReactNode;
}) {
  const [values,setValues] = useState<MenuPrice[]>();
  const [explaining,setExplaining] = useState(false);
  useEffect(() => {
    const stop = new AbortController();
    const search = new URLSearchParams({q:name.slice(0,80)});
    const read = (key:string) => api<{items:MenuPrice[]}>("food/commerce/" + key + "?" + search,"GET",undefined,stop.signal)
      .then(data => data.items).catch(() => []);
    Promise.all([read("food-web"),read("prepared")]).then(pages => {
      if (!stop.signal.aborted) setValues(pages.flat().filter(row => !/falthu[ -]+dhaba/i.test([row.restaurant,row.evidence?.restaurant,row.title,row.vendor].filter(Boolean).join(" "))));
    });
    return () => stop.abort();
  }, [name]);

  const checkout = values?.filter(row => row.checkout != null && row.quantity === servings)
    .sort((a,b) => a.checkout!-b.checkout!)[0];
  const menus = values?.filter(row => (row.quantity == null || row.quantity === 1) &&
    !/\b(?:half|family|serves [2-9]|meal for [2-9]|combo)\b/i.test(row.title))
    .sort((a,b) => Number(a.source === "historical" || a.fresh === false) - Number(b.source === "historical" || b.fresh === false) || a.price-b.price) ?? [];
  const menu = menus[0];
  const selected = checkout ?? (servings === 1 ? menu : undefined);
  const orderCost = checkout?.checkout ?? selected?.price ?? null;
  const historical = selected?.source === "historical" || selected?.fresh === false;
  const costDifference = !historical && cookCost != null && orderCost != null ? orderCost - cookCost : null;
  return <section className="dish-value" aria-labelledby="dish-value-label">
    <h3 id="dish-value-label">Cook vs order</h3>
    <div className="dish-value-grid">
      <div><span>Cook at home</span><strong>{cookCost == null ? "Estimate unavailable" : cash(cookCost)}</strong>
        <p>Ingredients used for {servings} {servings === 1 ? "serving" : "servings"}</p></div>
      <div><span>{checkout ? "Reviewed checkout" : historical ? "Historical menu reference" : "Restaurant prices"}</span>
        <strong>{orderCost != null ? cash(orderCost) : values ? "Price unavailable" : "Checking…"}</strong>
        <p>{selected ? [selected.evidence?.restaurant || selected.restaurant || "Published food reference", selected.area].filter(Boolean).join(" · ") : "Look up this dish on delivery apps."}</p></div>
    </div>
    {costDifference != null && <p className="dish-value-delta">{costDifference === 0 ? "The two listed amounts match." :
      <><strong>{cash(Math.abs(costDifference))}</strong> {costDifference > 0 ? "less to cook, based on the ingredient estimate" : "less on the order listing, before any unverified fees"}.</>}</p>}
    {!!menus.length && <div className="surface"><h4>Food prices</h4><ul className="work-rows">{menus.slice(0,6).map((row,index) => <li key={row.title + (row.restaurant || row.evidence?.restaurant || row.vendor) + index}>
      <span><strong>{row.evidence?.restaurant || row.restaurant || "Food price reference"}</strong><small>{row.title}{row.area ? " · "+row.area : ""}</small>
        <details><summary>Price source details</summary><small>{row.vendor} · {row.checked_at || row.observed_at ? dateLabel(row.checked_at || row.observed_at!) : "Date not recorded"}{row.source === "historical" || row.fresh === false ? " · Historical reference" : " · Published menu"} · Delivery and fees unverified</small>{row.url && <a href={row.url} target="_blank" rel="noreferrer" className="text-button">View source <ArrowRight size={14}/></a>}</details></span>
      <strong>{cash(row.price)}</strong></li>)}</ul></div>}
    <div className="offer-actions"><FoodPriceLink name={name} onLeave={onLeave} />
      <button type="button" className="button secondary" aria-expanded={explaining}
        onClick={() => setExplaining(value => !value)}>{explaining ? "Hide cost breakdown" : "See why and compare totals"}</button></div>
    {explaining && <div className="dish-value-explanation">
      <p>The cooking estimate values the ingredients used. Buying full packs may cost more upfront. {checkout ?
        "The order total comes from a reviewed checkout for the chosen number of servings." :
        "Check the restaurant’s portion size. Delivery, packaging, discounts and taxes can change the final total."}</p>
      {selected && <p>Price source: {selected.vendor} · {selected.checked_at || selected.observed_at ? dateLabel(selected.checked_at || selected.observed_at!) : "Date not recorded"}{historical && " · Historical, not a current price"}</p>}
      {selected?.url && <a href={selected.url} target="_blank" rel="noreferrer" className="text-button">
        <FoodImage food={{name:selected.title,image:selected.image}} /> View the published dish <ArrowRight size={16} /></a>}
      {children}
    </div>}
  </section>;
}
