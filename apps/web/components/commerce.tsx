"use client";

import { allowedImage, OFFLINE } from "./offline";

import { ArrowUpRight, CookingPot, Map as MapIcon, MapPin, Plus, ShoppingBasket, Utensils, X } from "lucide-react";
import dynamic from "next/dynamic";
import Image from "next/image";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useState, type MouseEvent } from "react";
import { Alert, AsyncForm, Blank, Modal } from "./common";
import { api, cash, dateLabel, paise, type Profile } from "./data";
import { LocationButton, useShoppingLocation } from "./shopping-location";
import { dadiCue } from "./dadi-settings";
import { GroceryFinder, groceryStores, retailerSearch } from "./grocery-finder";
import { foodPhoto } from "./food-photos";
import { FoodImage } from "./food-image";
import { VisualSearch } from "./visual-search";

const QuoteForm = dynamic(() => import("./comparison").then(module => module.QuoteForm));
const CheckoutImport = dynamic(() => import("./comparison").then(module => module.CheckoutImport));
const ComparisonPage = dynamic(() => import("./comparison").then(module => module.ComparisonPage));
const modes = [
  {key:"groceries", name:"Groceries", icon:ShoppingBasket},
  {key:"prepared", name:"Food delivery", icon:Utensils},
  {key:"meal", name:"Cook or order", icon:CookingPot},
] as const;
// All compare modes share the same client layout. Its query state is sufficient
// to select a mode, so don't queue a server navigation behind an in-flight
// price search. Next integrates pushState with useSearchParams and history.
function pushCompare(href:string) {
  if (window.location.pathname + window.location.search !== href) {
    window.history.pushState(null,"",href);
  }
}
function compareModeClick(event:MouseEvent<HTMLAnchorElement>,href:string) {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  pushCompare(href);
}

type Offer = {
  id: string; title: string; vendor: string; pack: string; brand?: string; product_id?: string;
  pack_quantity: number | null; pack_unit: "g" | "ml" | "each" | null; price: number | null; mrp?: number | null;
  available: boolean | null; fresh: boolean; source: string; observed_at: string; url: string | null; image: string | null;
  pincode?:string; area?:string; distance_km?:number;
};
type GroceryReference = {name:string; date:string; unit:string; price:number; scope:string; source:string; url:string};
type GroceryEstimate = {ingredient:string; ingredient_id:string; city:string; date:string; paise_per_kg:number; source:string; modelled:boolean};
type GroceryResults = {
  items: Offer[]; message: string; state: string; references?: GroceryReference[]; estimate?: GroceryEstimate|null;
  nearby?: {pincode:string; area:string; distance_km:number; items:Offer[]} | null;
};
type BasketLine = { offer: Offer; choices: string[]; required: number };
type Basket = {items: {
  vendor: string; rows: (Offer & {required:number; leftover:number; subtotal:number; used_value:number; packs:number})[];
  missing: string[]; complete: boolean; historical: boolean; subtotal: number;
}[]};
type Prepared = {
  id:number|string; title:string; vendor:string; price:number; fees:number|null; observed_total:number|null; checkout:number|null;
  observed_at:string; available:boolean|null; fresh:boolean; minutes:number|null; url:string|null; source:string;
  image?:string|null; pincode?:string; area?:string; city?:string;
  evidence?:{kind?:string; restaurant?:string; approximate?:boolean};
};
type PublicPrice = {title:string; vendor:string; price:number; url:string; source:"web"|"indexed"|"historical"; checked_at:string; expires?:string|null};
type PublicPack = PublicPrice & {id:string; pack:string; pack_quantity:number|null; pack_unit:string|null; near_pin:string; image:string|null; min_grams?:number|null; max_grams?:number|null; city?:string|null};
type PublicMeal = PublicPrice & {restaurant:string; area:string; image?:string|null};

function useWebPrices<T>(route:string, query:string, scope:string, cap?:number|null, retry=0) {
  const params = new URLSearchParams({q:query});
  if (cap) params.set("cap",String(cap));
  const path = "food/commerce/" + route + "?" + params;
  const key = [path,scope,retry].join("|");
  const [response,setResponse] = useState<{key:string;items:T[];alternatives?:T[];error?:string;estimate?:GroceryEstimate|null}>();
  useEffect(() => {
    if (query.length < 2) return;
    const stop = new AbortController();
    api<{items:T[];alternatives?:T[];estimate?:GroceryEstimate|null}>(path,"GET",undefined,stop.signal).then(value => setResponse({key,items:value.items,alternatives:value.alternatives,estimate:value.estimate}))
      .catch(() => {if (!stop.signal.aborted) setResponse({key,items:[],error:"Public price lookup could not finish. Open the provider or record a reviewed quote."});});
    return () => stop.abort();
  }, [path,key,query]);
  return response?.key === key ? response : undefined;
}

function webScope(row: PublicPrice, pin?:string) {
  if (row.source === "historical") return "Historical reference"+(row.checked_at ? " · reviewed "+dateLabel(row.checked_at,{day:"numeric",month:"short",year:"numeric"}) : " · Date not recorded")+" · Not a live price";
  if (row.source === "indexed") return "Published price snapshot"+(row.checked_at ? " · "+dateLabel(row.checked_at,{day:"numeric",month:"short",year:"numeric"}) : "")+" · Delivery unverified";
  return (pin ? "Web check near " + pin : "Public web price · Delivery unverified") +
    (row.checked_at ? " · " + dateLabel(row.checked_at,{day:"numeric",month:"short",year:"numeric"}) : "");
}

function productKey(offer: Offer) {
  return offer.product_id || offer.title.toLowerCase().replace(/\b\d+(?:\.\d+)?\s*(?:kg|ml|l|g|pcs?|pieces?)\b/g, "").replace(/[^a-z0-9]+/g, " ").trim();
}

function OfferPicture({ title, image, ingredient = true }: {title:string; image?:string|null;ingredient?:boolean}) {
  const [failed, setFailed] = useState(false);
  const exact = allowedImage(image) && !failed ? image : null;
  const fallback = foodPhoto(title,null,ingredient);
  const src = exact ?? fallback.src;
  return <div className={exact ? "pack-picture" : "pack-picture pack-picture-ingredient"}>
    <Image src={src} alt="" width={92} height={92} referrerPolicy="no-referrer" unoptimized={!!exact} onError={() => setFailed(true)} />
    {!exact && <small className="photo-reference" title={fallback.label}>Reference</small>}
  </div>;
}

function QuantityEstimate({estimate, amount}: {estimate:GroceryEstimate; amount:number}) {
  const [quantity,setQuantity] = useState(amount > 0 ? amount : 500);
  return <section className="surface grocery-estimate" aria-label="Budget estimate">
    <div className="grocery-estimate-summary">
      <OfferPicture title={estimate.ingredient} />
      <div><span className="grocery-estimate-tag">Planning estimate · {estimate.city}</span>
        <h2>{estimate.ingredient}</h2><p>{cash(estimate.paise_per_kg)}/kg</p></div>
      <div className="grocery-estimate-total" aria-live="polite">
        <small>Estimated cost for {quantity} g</small>
        <strong>{cash(Math.round(estimate.paise_per_kg * quantity / 1000))}</strong>
      </div>
    </div>
    <div className="grocery-quantity-choices" aria-label="Choose a quantity">
      {[100,250,500,1000].map(grams => <button type="button" key={grams} aria-pressed={quantity === grams}
        onClick={() => setQuantity(grams)}><span>{grams === 1000 ? "1 kg" : grams + " g"}</span><strong>{cash(Math.round(estimate.paise_per_kg * grams / 1000))}</strong></button>)}
      <label>Custom (g)<input type="number" min={1} max={50000} value={quantity}
        onChange={event => setQuantity(Math.max(1,Math.min(50000,Math.floor(Number(event.target.value) || 1))))} /></label>
    </div>
    <p className="muted">{estimate.source} · dated {dateLabel(estimate.date,{day:"numeric",month:"short",year:"numeric"})}.
      {estimate.modelled ? " Sample budget model, not measured market data." : " Regional reference, not a retailer quote."} Pack prices, fees and availability may differ.</p>
  </section>;
}

function GrocerySearch({ query, amount, account }: {query: string;amount:number;account:string}) {
  const {location, loading, edit} = useShoppingLocation();
  const [response, setResponse] = useState<{query:string; data:GroceryResults}>();
  const [failure, setFailure] = useState<{query:string; message:string}>();
  const result = response?.query === query ? response.data : undefined;
  const error = failure?.query === query ? failure.message : "";
  const [retry, setRetry] = useState(0);
  const webResponse = useWebPrices<PublicPack>("grocery-web",loading ? "" : query,location.pincode,null,retry);
  const otherPacks = !webResponse?.items.length && !!webResponse?.alternatives?.length;
  const web = otherPacks ? webResponse?.alternatives : webResponse?.items;
  const estimate = result?.estimate ?? webResponse?.estimate;
  const quantityMatch = query.match(/\b(\d+(?:\.\d+)?)\s*(kg|g|grams?)\b/i);
  const requestedGrams = amount || (quantityMatch ? Math.min(50000,Math.round(Number(quantityMatch[1])*(quantityMatch[2].toLowerCase() === "kg" ? 1000 : 1))) : 500);
  const [sort, setSort] = useState("match");
  const [store, setStore] = useState("");
  const [checks, setChecks] = useState<Record<string,{query:string; exactOnly?:boolean; result?:GroceryResults; error?:boolean}>>({});
  const storageKey = "cravo-basket:" + account + ":" + location.pincode;
  const [lines, setLines] = useState<BasketLine[]>(() => {
    try {return JSON.parse(sessionStorage.getItem(storageKey) ?? "[]");}
    catch {return [];}
  });
  useEffect(() => {try {sessionStorage.setItem(storageKey,JSON.stringify(lines));} catch {}}, [lines,storageKey]);
  const [basket, setBasket] = useState<Basket>();
  useEffect(() => {
    if (!query || !location.pincode) return;
    const stop = new AbortController();
    api<GroceryResults>("food/commerce/groceries?" + new URLSearchParams({q:query}), "GET", undefined, stop.signal)
      .then(value => {
        setResponse({query,data:value});
        if (value.items.length && value.state === "ready") {
          const missing = groceryStores.slice(0,4).filter(([,vendor]) => !value.items.some(row => row.vendor === vendor));
          setChecks(checks => ({...checks,...Object.fromEntries(missing.map(([key]) => [key,{query,exactOnly:true}]))}));
          for (const [key] of missing) {
            const params = new URLSearchParams({q:query,retailer:key,same_pin:"true"});
            api<GroceryResults>("food/commerce/groceries?" + params, "GET", undefined, stop.signal)
              .then(result => setChecks(values => values[key]?.query === query && values[key]?.exactOnly
                ? {...values,[key]:{query,exactOnly:true,result}} : values))
              .catch(() => {if (!stop.signal.aborted) setChecks(values => values[key]?.query === query && values[key]?.exactOnly
                ? {...values,[key]:{query,exactOnly:true,error:true}} : values);});
          }
        }
        const comparable = value.items.filter(row => row.fresh && row.price != null && row.available && row.pack_quantity);
        const lower = comparable.find(row => comparable.some(other => other.vendor !== row.vendor &&
          productKey(row) === productKey(other) && row.pack_unit === other.pack_unit &&
          row.pack_quantity === other.pack_quantity && row.price! < other.price!));
        if (lower) dadiCue(lower.vendor + " had a lower observed shelf price for the same pack.", "approve");
        else if (value.items.length && new Set(value.items.map(row => row.vendor)).size > 1)
          dadiCue("There are observations from a few shops. Check the dates and pack sizes before you choose.", "approve");

      }).catch(error => {if (!stop.signal.aborted) setFailure({query,message:error.message});});
    return () => stop.abort();
  }, [query, location.city, location.pincode, location.point?.lat, location.point?.lon, retry]);

  const checked = Object.values(checks).filter(check => check.query === query && check.result);
  const exact = [...(result?.items ?? []), ...checked.flatMap(check => check.result?.items ?? [])];
  const near = [...(result?.nearby?.items ?? []), ...checked.flatMap(check => check.result?.nearby?.items ?? [])];
  const rows = Array.from(new Map([...exact,...near].map(row => [row.pincode + ":" + row.id,row])).values());
  const onlyNearby = !exact.length && !!near.length;
  // Group by the actual retailer identity, not by product/pack. Every distinct
  // observed or published pack remains a child row with its own price and provenance.
  const retailerKey=(vendor:string)=>{
    const name=vendor.trim().toLocaleLowerCase().replace(/\s+/g," ");
    const compact=name.replace(/[^a-z0-9]/g,"");
    // Normalize only known retailer aliases; unrelated stores retain their own names.
    if(compact==="bigbasket")return "bigbasket";
    if(compact==="instamart"||compact==="swiggyinstamart")return "swiggy instamart";
    if(compact==="jiomart")return "jiomart";
    if(compact==="flipkartminutes")return "flipkart minutes";
    return name;
  };
  type RetailerGroup={key:string;vendor:string;observed:Offer[];published:PublicPack[]};
  const retailerGroups=new Map<string,RetailerGroup>();
  function getRetailer(vendor:string) {
    const key=retailerKey(vendor);
    const existing=retailerGroups.get(key);
    if(existing)return existing;
    const group:RetailerGroup={key,vendor,observed:[],published:[]};
    retailerGroups.set(key,group);
    return group;
  }
  for(const row of rows)getRetailer(row.vendor).observed.push(row);
  for(const row of web ?? [])getRetailer(row.vendor).published.push(row);
  const retailers=[...retailerGroups.values()];
  const activeStore=retailerGroups.has(store)?store:"";
  const groups=retailers.filter(group=>!activeStore||group.key===activeStore);
  const minPrice=(group:RetailerGroup)=>Math.min(Infinity,...group.observed.map(row=>row.price ?? Infinity),...group.published.map(row=>row.price));
  const latest=(group:RetailerGroup)=>[...group.observed.map(row=>row.observed_at),...group.published.map(row=>row.checked_at)].sort().at(-1) ?? "";
  if(sort==="price")groups.sort((a,b)=>minPrice(a)-minPrice(b));
  if(sort==="latest")groups.sort((a,b)=>latest(b).localeCompare(latest(a)));
  function startSearch(term: string) {
    setResponse(undefined); setFailure(undefined); setStore("");setChecks({});
    if (term === query) setRetry(value => value + 1);
    else pushCompare("/compare?" + new URLSearchParams({q:term}));
    if (!location.pincode) edit();
  }
  async function checkStore(key: string) {
    if (!location.pincode) {edit();return;}
    setChecks(values => ({...values,[key]:{query}}));
    try {
      const result = await api<GroceryResults>("food/commerce/groceries?" + new URLSearchParams({q:query,retailer:key}));
      setChecks(values => values[key]?.query === query ? {...values,[key]:{query,result}} : values);
    } catch {
      setChecks(values => values[key]?.query === query ? {...values,[key]:{query,error:true}} : values);
    }
  }
  function add(offer: Offer) {
    const choices = [...new Set([offer.id, ...exact.filter(item =>
      productKey(item) === productKey(offer) && item.pack_unit === offer.pack_unit).map(item => item.id)])].slice(0,10);
    setBasket(undefined);
    setLines(rows => rows.some(row => productKey(row.offer) === productKey(offer) && row.offer.pack_unit === offer.pack_unit)
      ? rows.map(row => productKey(row.offer) === productKey(offer) && row.offer.pack_unit === offer.pack_unit ?
        {...row, choices:[...new Set([...row.choices, ...choices])].slice(0,10)} : row)
      : [...rows,{offer, choices, required:offer.pack_unit === "g" && amount > 0 ? amount : offer.pack_quantity!}]);
  }
  return <div className="phase7-flow">
    <section className="surface commerce-search grocery-hero">
      <div className="section-heading"><div><h2>Compare your groceries</h2><p>Find the pack you need and see what stores charge.</p></div><LocationButton /></div>
      {location.pincode_approximate && <p className="grocery-location-note">Suggested pincode {location.pincode}. Check it against your delivery address.</p>}
      {(!loading && !location.pincode) && <div className="provider-note"><strong>Set a delivery pincode to search.</strong>
        <button type="button" className="text-button" onClick={edit}>Choose shopping location <ArrowUpRight size={16} /></button></div>}
      <GroceryFinder key={query} query={query} disabled={loading} onSearch={startSearch} />
      {amount > 0 && <p>Shopping list quantity · {amount} g still needed</p>}
    </section>
    {estimate && <QuantityEstimate key={query + estimate.city + estimate.ingredient_id + requestedGrams} estimate={estimate} amount={requestedGrams} />}
    {!!retailers.length && <section aria-labelledby="grocery-offers" className="phase7-flow grocery-offers">
      <div className="section-heading"><div><h2 id="grocery-offers" tabIndex={-1}>{retailers.length} {retailers.length===1?"retailer":"retailers"} for {query}</h2>
        <p className="muted">Compare matching packs by store. {otherPacks ? "Published alternatives are other sizes, not the exact requested pack. " : ""}Listed prices may be dated; confirm stock, fees and delivery at your address.{onlyNearby ? " Nearby observations are not at your delivery pincode." : ""}</p></div>
        <div className="commerce-sorts"><label>Retailer<select value={activeStore} onChange={event=>setStore(event.target.value)}>
          <option value="">All retailers</option>{retailers.map(group=><option key={group.key} value={group.key}>{group.vendor}</option>)}</select></label>
          <label>Sort<select value={sort} onChange={event=>setSort(event.target.value)}><option value="match">Best match</option><option value="price">Pack price</option><option value="latest">Latest observation</option></select></label></div>
      </div>
      <div className="retailer-groups" role="group" aria-label="Retailer pack prices">{groups.map(group=>{
        const supported=groceryStores.find(([,vendor])=>retailerKey(vendor)===group.key);
        const check=supported && checks[supported[0]]?.query===query ? checks[supported[0]] : undefined;
        const checking=!!check&&!check.result&&!check.error;
        const storeLink=retailerSearch(supported?.[1]??group.vendor,query);
        const variants=[
          ...group.observed.map(offer=>({kind:"observed" as const,offer})),
          ...group.published.map(offer=>({kind:"published" as const,offer})),
        ];
        if(sort==="price")variants.sort((a,b)=>(a.offer.price??Infinity)-(b.offer.price??Infinity));
        if(sort==="latest")variants.sort((a,b)=>(b.kind==="observed"?b.offer.observed_at:b.offer.checked_at).localeCompare(a.kind==="observed"?a.offer.observed_at:a.offer.checked_at));
        return <article className="surface retailer-pack-group" key={group.key}>
          <header className="retailer-pack-heading"><div><h3>{group.vendor}</h3><p className="muted">{variants.length} {variants.length===1?"pack listing":"pack listings"}</p></div>
            <div className="retailer-group-actions">
              {supported && !OFFLINE && <button type="button" className="text-button" disabled={checking||loading||result?.state==="offline"} onClick={()=>void checkStore(supported[0])}>{checking?"Checking…":"Recheck prices"}</button>}
              {storeLink && <a className="icon-button" href={storeLink} target="_blank" rel="noreferrer" aria-label={"Search "+group.vendor+" for "+query} title="Open retailer"><ArrowUpRight size={17}/></a>}
            </div></header>
          <ul className="retailer-pack-list">{variants.map(variant=>{
            if(variant.kind==="published"){
              const row=variant.offer;
              return <li key={"published:"+row.id} className="retailer-pack-variant">
                <OfferPicture title={row.title} image={row.image}/>
                <div className="retailer-pack-copy"><strong>{row.title}</strong><span className="retailer-pack-size">{row.pack}</span>
                  <small>{row.city?row.city+" · ":""}{webScope(row,row.near_pin)}</small></div>
                <div className="retailer-pack-price"><strong>{cash(row.price)}</strong>
                  {row.pack_quantity&&row.pack_unit!=="each"&&<small>{cash(Math.round(row.price*1000/row.pack_quantity))}/{row.pack_unit==="g"?"kg":"L"}</small>}
                  {row.min_grams&&row.max_grams&&<small>{cash(Math.round(row.price*1000/row.max_grams))}–{cash(Math.round(row.price*1000/row.min_grams))}/kg</small>}</div>
                <div className="retailer-variant-actions"><a className="button secondary" href={row.url} target="_blank" rel="noreferrer" aria-label={"View "+row.vendor+" source for "+row.title+" "+row.pack}>View product <ArrowUpRight size={15}/></a></div>
              </li>;
            }
            const offer=variant.offer;
            const nearby=offer.pincode!==location.pincode&&!!offer.pincode;
            const target=offer.url??retailerSearch(offer.vendor,[offer.title,offer.pack].filter(Boolean).join(" "));
            return <li key={"observed:"+offer.pincode+":"+offer.id} className="retailer-pack-variant">
              <OfferPicture title={offer.title} image={offer.image}/>
              <div className="retailer-pack-copy"><strong>{offer.title}</strong><span className="retailer-pack-size">{[offer.brand,offer.pack].filter(Boolean).join(" · ")}</span>
                {nearby&&<small><MapPin size={13}/>{[offer.area,offer.pincode,offer.distance_km!=null&&`about ${offer.distance_km.toLocaleString("en-IN",{maximumFractionDigits:1})} km away`].filter(Boolean).join(" · ")}</small>}
                <small>{offer.available===false?"Out of stock when observed":offer.available===true?"In stock when observed":"Stock unknown"} · {offer.fresh?"Observed ":"Older price · "}{dateLabel(offer.observed_at,{day:"numeric",month:"short",year:"numeric"})}</small></div>
              <div className="retailer-pack-price"><strong>{offer.price==null?"Unavailable":cash(offer.price)}</strong>
                {offer.price!=null&&offer.mrp!=null&&offer.mrp>offer.price&&<del>{cash(offer.mrp)}</del>}
                {offer.price!=null&&offer.pack_quantity&&<small>{cash(Math.ceil(offer.price*(offer.pack_unit==="each"?1:1000)/offer.pack_quantity))}/{offer.pack_unit==="g"?"kg":offer.pack_unit==="ml"?"L":"item"}</small>}</div>
              <div className="retailer-variant-actions">
                {target&&<a className="button secondary offer-link" href={target} target="_blank" rel="noreferrer" aria-label={(offer.url?"Open ":"Search for ")+offer.title+" "+offer.pack+" on "+offer.vendor}>{offer.url?"Open product":"Search product"} <ArrowUpRight size={15}/></a>}
                {!nearby&&offer.available&&offer.price!=null&&offer.pack_quantity&&<button className="button secondary" disabled={lines.length>=8} onClick={()=>add(offer)} aria-label={"Add "+offer.title+" "+offer.pack+" from "+offer.vendor+" to basket"}><Plus size={15}/> Add to basket</button>}
              </div>
            </li>;
          })}</ul>
        </article>;
      })}</div>
      <Link className="text-button" href={{pathname:"/markets",query:{q:query,required_g:requestedGrams}}}><MapIcon size={17}/> Find local shops for {query} <ArrowUpRight size={15}/></Link>
    </section>}
    {webResponse?.error && <p role="status" className="provider-note">{webResponse.error}</p>}
    {query && location.pincode && !result && !error && <p role="status" className="surface">Looking up offers for {query} in {location.pincode}…</p>}
    {error && <div className="retry"><Alert>{error}</Alert><button type="button" className="button secondary" onClick={() => startSearch(query)}>Try again</button></div>}
    {result && !rows.length && (!web?.length && !estimate || !!result.references?.length) && <section className="surface phase7-flow" aria-labelledby="grocery-reference-fallback">
      <div role="status"><h2 id="grocery-reference-fallback">{result.state === "offline" ? "Offline price references" : result.state === "unavailable" ? "Live retailer feeds unavailable" : web?.length ? "No delivery-area observations" : "No matching listings for " + query}</h2>
        <p className="muted">{result.state === "unavailable" ? "Live shelf prices could not be retrieved. Use the published prices or regional planning estimate above when available, or open a store directly." : result.message}</p></div>
      {!!result.references?.length && <div><h3>Reference prices</h3>
        <p className="muted">Use these to estimate your budget. Check the retailer for stock and checkout prices.</p>
        <ul className="work-rows">{result.references.map(row => <li key={row.scope + row.date + row.price}>
          <span><strong>{row.name} · {row.scope}</strong><small>{row.source} · {dateLabel(row.date,{day:"numeric",month:"short",year:"numeric"})}</small></span>
          <strong>{cash(row.price)}/{row.unit}</strong>
          <a className="text-button" href={row.url} target="_blank" rel="noreferrer">View price source <ArrowUpRight size={15} /></a>
        </li>)}</ul></div>}
      <div className="offer-actions">
        {result.state === "unavailable" && <button type="button" className="button secondary" onClick={() => startSearch(query)}>Try again</button>}
        <button type="button" className="text-button" onClick={edit}>Change shopping location</button>
      </div>
    </section>}
    {!!rows.length && result?.message && !exact.length && <p role="status" className="provider-note">{result.message}</p>}
    {lines.length > 0 && <section className="surface phase7-flow" aria-labelledby="basket-heading">
      <div><h2 id="basket-heading">Compare your basket</h2><p className="muted">Enter how much you need. Cravo calculates the cost of buying whole packs.</p></div>
      <AsyncForm action={async () => {
        setBasket(await api<Basket>("food/commerce/basket", "POST", {lines:lines.map(row => ({offers:row.choices,required:row.required}))}));
      }}>{busy => <>
        <ul className="basket-rows">{lines.map((row,index) => <li key={row.offer.id}>
          <label>{row.offer.title} ({row.offer.pack_unit})<input type="number" value={row.required || ""} min={1} max={50000} required
            onChange={event => {const required=Number(event.target.value);setBasket(undefined);setLines(values => values.map((value,i) => i === index ? {...value,required} : value));}} /></label>
          <button type="button" className="icon-button" aria-label={"Remove " + row.offer.title}
            onClick={() => {setBasket(undefined);setLines(values => values.filter((_,i) => i !== index));}}><X size={18} /></button></li>)}</ul>
        <button className="button primary" disabled={busy}>{busy ? "Comparing…" : "Compare basket"}</button>
      </>}</AsyncForm>
      {basket && (basket.items.length ? <div className="offer-grid">{basket.items.map(item => <article className="basket-option" key={item.vendor}>
        <p className="offer-vendor">{item.complete ? "Complete basket" : "Partial basket"}{item.historical ? " · Older prices" : ""}</p>
        <h3>{item.vendor}</h3><strong>{cash(item.subtotal)} <small>shelf subtotal</small></strong>
        <ul>{item.rows.map((row,index) => <li key={row.id + index}>{row.packs} × {row.title} · {row.vendor} · {cash(row.subtotal)}.
          <small>{row.leftover} {row.pack_unit} left over · {cash(row.used_value)} for amount used</small></li>)}</ul>
        {!!item.missing.length && <p className="muted">Missing {item.missing.join(", ")}</p>}
        <p className="muted">Checkout fees unknown.</p></article>)}</div> : <Blank title="No eligible offers for this basket">Try refreshing the product searches.</Blank>)}
    </section>}
    {!query && <div className="commerce-cross"><Link className="surface" href="/compare?mode=prepared"><Utensils size={20} /> Explore prepared food <ArrowUpRight size={17} /></Link>
      <Link className="surface" href="/markets"><MapIcon size={20} /> Find local markets <ArrowUpRight size={17} /></Link></div>}
  </div>;
}

type DeliveryOffer = {
  id:string; title:string; amount:number; provider:string; restaurant?:string; area?:string;
  image?:string|null; url?:string|null; label:string; menuPrice?:number; minutes?:number|null; historical?:boolean; date?:string; total?:boolean;
};

function DeliveryCard({item}: {item:DeliveryOffer}) {
  const restaurant=item.restaurant?.trim() || undefined;
  const priceLabel=item.total ? (item.historical ? "Recorded total" : "Observed checkout") : "Menu price";
  return <article className="delivery-menu-card restaurant-price-card">
    <div className="restaurant-card-photo">
      <FoodImage food={{name:item.title,image:item.image}} />
    </div>
    <div className="delivery-menu-copy restaurant-card-copy">
      <div className="restaurant-card-heading">
        <h4>{restaurant || item.title}</h4>
        {restaurant && <p className="restaurant-card-dish">{item.title}</p>}
        <p className="restaurant-card-location"><MapPin size={15} aria-hidden />{item.area || "Location not recorded"}</p>
      </div>
      <div className="delivery-menu-price"><strong>{cash(item.amount)}</strong>
        <span>{priceLabel}{item.minutes ? " · " + item.minutes + " min" : ""}</span>
      </div>
      {item.menuPrice != null && <p className="muted">Menu subtotal {cash(item.menuPrice)}</p>}
      <div className="restaurant-source-note">
        {item.date && <span>{dateLabel(item.date,{day:"numeric",month:"short",year:"numeric"})}</span>}
        <span>{item.historical ? "Dated price · not live" : item.total ? "Checkout observation" : "Delivery unverified"}</span>
      </div>
      <details className="muted restaurant-source-details"><summary>Price source details</summary><p>{item.provider} · {item.label}</p>
        {item.url && <a className="text-button" href={item.url} target="_blank" rel="noreferrer">View source menu <ArrowUpRight size={15} /></a>}</details>
    </div>
  </article>;
}

function PreparedSearch({ query, cap }: {query: string; cap: string}) {
  const {location, loading} = useShoppingLocation();
  const connectionNotice = useSearchParams().get("swiggy");
  const [result, setResult] = useState<Prepared[]>();
  const [entry, setEntry] = useState<"menu" | "checkout">();
  const [vendor,setVendor] = useState("");
  const [swiggy,setSwiggy] = useState(OFFLINE ? "offline" : "checking");
  const [connecting,setConnecting] = useState(false);
  const [connectionError,setConnectionError] = useState("");
  const [revision, setRevision] = useState(0);
  const [draft,setDraft] = useState({cap,value:cap});
  const budget = draft.cap === cap ? draft.value : cap;
  const close = () => {setEntry(undefined);setRevision(value => value+1);};
  const [error, setError] = useState("");
  const label = [location.area,location.city,location.pincode].filter(Boolean).join(" ");
  const webResponse = useWebPrices<PublicMeal>("food-web",loading ? "" : query,label,null,revision);
  const web = webResponse?.items;
  const limit = paise(cap);
  useEffect(() => {
    if (loading) return;
    const stop = new AbortController();
    if (!query) {
      if (OFFLINE) return;
      api<{connected:boolean;status:string;can_connect:boolean}>("food/swiggy/connection","GET",undefined,stop.signal)
        .then(value => setSwiggy(value.status)).catch(() => setSwiggy("status_unavailable"));
      return () => stop.abort();
    }
    const params = new URLSearchParams({q:query});
    api<{items:Prepared[];swiggy_status:string}>("food/commerce/prepared?" + params, "GET", undefined, stop.signal)
      .then(value => {setResult(value.items);setSwiggy(OFFLINE ? "offline" : value.swiggy_status);}).catch(error => {if (!stop.signal.aborted) setError(error.message);});
    return () => stop.abort();
  }, [query, loading, label, revision]);
  async function connect() {
    if (OFFLINE) return;
    setConnecting(true);setConnectionError("");
    try {
      const {url} = await api<{url:string}>("food/swiggy/connect?" + new URLSearchParams({q:query}), "POST");
      window.location.assign(url);
    } catch (failure) {
      setConnectionError(failure instanceof Error ? failure.message : "Swiggy sign-in could not start.");
    } finally {setConnecting(false);}
  }
  async function disconnect() {
    if (OFFLINE) return;
    setConnectionError("");
    try {
      await api("food/swiggy/connection","DELETE");
      setSwiggy("connect");
      setResult(values => values?.filter(row => row.evidence?.kind !== "live_menu"));
    } catch {setConnectionError("Could not disconnect Swiggy. Try again.");}
  }
  const excluded = (name?:string) => /falthu[ -]+dhaba/i.test(name ?? "");
  const saved = (result ?? []).filter(row => !excluded(row.evidence?.restaurant) && !excluded(row.title));
  const offers: DeliveryOffer[] = [
    ...saved.map(row => ({
      id:String(row.id), title:row.title, amount:row.checkout ?? row.observed_total ?? row.price, provider:row.vendor,
      restaurant:row.evidence?.restaurant, area:[row.area,row.city,row.pincode].filter(Boolean).join(" · ") || undefined,
      image:row.image, url:row.url, minutes:row.minutes, date:row.observed_at,
      total:row.checkout != null || row.observed_total != null,
      menuPrice:row.checkout != null || row.observed_total != null ? row.price : undefined, historical:!row.fresh && row.evidence?.kind !== "live_menu",
      label:(row.evidence?.kind === "live_menu" ? "Connected menu" : row.checkout != null || row.observed_total != null ? "Reviewed checkout" : "Saved observation") + " · " + dateLabel(row.observed_at,{day:"numeric",month:"short",year:"numeric"}),
    })),
    ...(web ?? []).filter(row => !excluded(row.restaurant) && !saved.some(item =>
      item.vendor.toLowerCase() === row.vendor.toLowerCase() && item.title.toLowerCase() === row.title.toLowerCase() &&
      item.evidence?.restaurant?.toLowerCase() === row.restaurant.toLowerCase()
    )).map(row => ({
      id:[row.vendor,row.restaurant,row.title].join(":"), title:row.title, amount:row.price, provider:row.vendor,
      restaurant:row.restaurant, area:row.area, image:row.image, url:row.url,
      historical:row.source === "historical", date:row.checked_at,
      total:false, label: webScope(row),
    })),
  ].sort((a,b) => a.amount-b.amount);
  const historical = offers.filter(item => item.historical);
  const priced = offers.filter(item => !item.historical && (!limit || item.amount <= limit));
  const above = offers.filter(item => !item.historical && limit && item.amount > limit);
  const shown = [...priced, ...historical];
  function search(term:string) {
    if (term.trim().length < 2) return;
    const params=new URLSearchParams({mode:"prepared", q:term.trim().slice(0,80)});
    if (budget.trim()) params.set("cap",budget);
    setDraft({cap:budget,value:budget});
    pushCompare("/compare?" + params);
  }

  return <div className="phase7-flow">
    <section className="surface commerce-search delivery-hero">
      <div className="section-heading"><div><h2>Compare food delivery</h2>
        <p>Find a dish and compare published restaurant menu references and your reviewed prices.</p></div><LocationButton /></div>
      <form className="commerce-query prepared-query" onSubmit={event => {event.preventDefault();search(query);}}>
        <div><span className="delivery-field-label">Dish or restaurant</span><VisualSearch key={query} scope="dishes"
          label="Search dishes or restaurants" value={query} placeholder="Try chicken biryani or veg thali" onSearch={search} /></div>
        <label>Budget (₹)<input name="cap" type="number" min={1} max={100000} step=".01" value={budget}
          onChange={event => setDraft({cap,value:event.target.value})} placeholder="Optional" /></label>
        <button className="button secondary" disabled={!query}>Apply budget</button>
      </form>
    </section>
    <section className="delivery-comparison" aria-labelledby="delivery-platforms">
      <div className="section-heading"><div><h2 id="delivery-platforms">Food prices</h2>
        <p className="muted">Menu references may be dine-in prices. Delivery fees, stock and checkout amounts are unknown unless reviewed.</p></div>
        <button type="button" className="button secondary" onClick={() => setEntry("checkout")}>Import a checkout <ArrowUpRight size={16} /></button>
      </div>
      {OFFLINE && <p className="muted" role="status">Offline: showing saved observations and dated references. Live checkout, account sign-in and delivery availability require internet.</p>}
      {!!query && (!web || !result) && !error && <p role="status" className="provider-note">Checking public menus and your saved prices…</p>}
      {webResponse?.error && <p role="status" className="provider-note">{webResponse.error}</p>}
      {!!offers.length && <section className="surface delivery-app" aria-label="Restaurant prices">
        <div className="delivery-app-heading"><Utensils size={22} /><div><h3>Restaurant prices</h3>
          <p>{shown.length} price {shown.length === 1 ? "listing" : "listings"} shown{limit ? ` · ${priced.length} published or reviewed prices up to ${cash(limit)}` : ""}</p></div></div>
        {!!historical.length && <p className="muted restaurant-results-note">Dated prices are shown alongside other listings for reference. They are not current checkout totals or counted toward the budget comparison.</p>}
        {!!shown.length && <div className="delivery-offers restaurant-price-grid">{shown.map(item => <DeliveryCard key={item.id} item={item} />)}</div>}
        {!!above.length && <details className="delivery-over-budget"><summary>{above.length} prices above {cash(limit!)}</summary>
          <div className="delivery-offers restaurant-price-grid">{above.map(item => <DeliveryCard key={item.id} item={item} />)}</div></details>}
      </section>}
      {!!query && web && result && !offers.length && <Blank title="No matching published food prices">Try a different dish or record a price you have reviewed.</Blank>}
      {!OFFLINE && <details className="surface"><summary>Optional account connections</summary>
        <p className="muted">Live account prices require provider approval and a secure connection. Published menu references do not require sign-in.</p>
        {swiggy === "connect" && <button type="button" className="button secondary" disabled={connecting} onClick={() => void connect()}>{connecting ? "Connecting…" : "Connect Swiggy"}</button>}
        {["connected","needs_location","unavailable"].includes(swiggy) && <button type="button" className="text-button" onClick={() => void disconnect()}>Disconnect Swiggy</button>}
        {["approval_required","deployment_not_ready","status_unavailable"].includes(swiggy) && <p>Account connection is not available on this deployment.</p>}
      </details>}
    </section>
    {(connectionError || connectionNotice === "failed") && <Alert>{connectionError || "Swiggy sign-in could not finish. Connect again to retry."}</Alert>}
    {error && <Alert>{error}</Alert>}
    <section className="surface prepared-actions"><h2>Continue your search</h2>
      {revision > 0 && <p role="status">Private observation saved.</p>}
      <p className="muted">Import a checkout screenshot to compare total costs, including fees. You can also record a private reviewed menu price.</p>
      <div className="offer-actions">
        <a className="button secondary" target="_blank" rel="noreferrer" href={"https://www.google.com/maps/search/?" + new URLSearchParams({api:"1",query:(query || "ready meals") + " near " + label})}>Nearby restaurants <ArrowUpRight size={15} /></a>
        <button type="button" className="text-button" onClick={() => {setVendor("");setEntry("menu");}}>Record a menu price <ArrowUpRight size={15} /></button>
      </div>
    </section>
    {entry && <Modal title={entry === "menu" ? "Record a menu price" : "Import a checkout screenshot"} onClose={() => setEntry(undefined)} wide>
      {entry === "menu" ? <QuoteForm standalone meals={[]} ingredients={[]} recipe="" initialVendor={vendor} initialTitle={query} onSaved={close} /> :
        <CheckoutImport standalone meals={[]} recipe="" onSaved={close} />}
    </Modal>}
  </div>;
}

export function CommercePage({ city, usualMinutes, account }: {city: Profile["city"]; usualMinutes: number; account:string}) {
  const params = useSearchParams();
  const selected = params.get("mode");
  const mode = selected === "prepared" || selected === "meal" ? selected : params.has("recipe") ? "meal" : "groceries";
  const query = params.get("q")?.slice(0,80) ?? "";
  const cap = params.get("cap") ?? "";
  const amount = Math.min(50000,Math.max(0,Math.ceil(Number(params.get("required_g")) || 0)));
  const {location} = useShoppingLocation();
  return <div className="phase7-flow commerce-page">
    <nav className="segmented commerce-tabs" aria-label="Compare modes">
      {modes.map(({key,name,icon:Icon}) => {
        const href=key === "groceries" ? "/compare" : "/compare?mode=" + key;
        return <Link key={key} aria-current={mode === key ? "page" : undefined} href={href} prefetch={false}
          onClick={event => compareModeClick(event,href)}><Icon size={17} /> {name}</Link>;
      })}
      <Link href="/markets"><MapIcon size={17} /> Local markets</Link>
    </nav>
    {mode === "groceries" && <GrocerySearch key={location.pincode} query={query} amount={amount} account={account} />}
    {mode === "prepared" && <PreparedSearch key={[location.city,location.area,location.pincode,query].join("|")} query={query} cap={cap} />}
    {mode === "meal" && <ComparisonPage city={city} usualMinutes={usualMinutes} />}
    <Link className="text-button" href="/photo-credits" target="_blank">Photo credits <ArrowUpRight size={14} /></Link>
  </div>;
}
