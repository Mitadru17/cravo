"use client";

import Image from "next/image";
import { VisualSearch } from "./visual-search";

const staples = [
  ["Paneer", "paneer", "Dairy"],
  ["Milk", "milk", "Dairy"],
  ["Curd", "curd", "Dairy"],
  ["Tomato", "tomato", "Produce"],
  ["Atta", "atta", "Flour"],
  ["Eggs", "egg", "Protein"],
  ["Chicken breast", "chicken-breast", "Protein"],
];

const searchUrls: Record<string, string> = {
  Blinkit: "https://blinkit.com/s/?q=",
  Zepto: "https://www.zepto.com/search?query=",
  BigBasket: "https://www.bigbasket.com/ps/?q=",
  "Swiggy Instamart": "https://www.swiggy.com/instamart/search?query=",
  JioMart: "https://www.jiomart.com/search/",
  DMart: "https://www.dmart.in/search?searchTerm=",
  "Flipkart Minutes": "https://www.flipkart.com/search?q=",
};

export const groceryStores = [
  ["blinkit","Blinkit"], ["zepto","Zepto"], ["bigbasket","BigBasket"],
  ["instamart","Swiggy Instamart"], ["jiomart","JioMart"],
] as const;

export function retailerSearch(vendor: string, term: string) {
  const base = searchUrls[vendor];
  return base ? base + encodeURIComponent(term) : null;
}

export function GroceryFinder({query, disabled, onSearch}: {query:string;disabled:boolean;onSearch:(term:string)=>void}) {
  return <div className="grocery-finder">
    <VisualSearch scope="groceries" label="Search groceries" value={query} disabled={disabled}
      placeholder="Find a product or ingredient" onSearch={term => {if (term.length >= 2) onSearch(term.slice(0,80));}} />
    <div className="grocery-staples" aria-label="Popular groceries">
      {staples.map(([name,id,category]) => <button key={id} type="button" aria-pressed={query.toLowerCase() === name.toLowerCase()}
        disabled={disabled} onClick={() => onSearch(name)}>
        <Image src={"/ingredients/" + id + ".webp"} alt="" width={112} height={72} />
        <span><strong>{name}</strong><small>{category}</small></span>
      </button>)}
    </div>
  </div>;
}
