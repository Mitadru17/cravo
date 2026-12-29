"use client";

import { allowedImage, OFFLINE } from "./offline";

import { ArrowUpRight, CookingPot, Map as MapIcon, MapPin, Plus, ShoppingBasket, Utensils, X } from "lucide-react";
import dynamic from "next/dynamic";
import Image from "next/image";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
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
  image?:string|null; pincode?:string;
  evidence?:{kind?:string; restaurant?:string; approximate?:boolean};
};
type PublicPrice = {title:string; vendor:string; price:number; url:string; source:"web"|"indexed"|"historical"; checked_at:string; expires?:string|null};
type PublicPack = PublicPrice & {id:string; pack:string; pack_quantity:number|null; pack_unit:string|null; near_pin:string; image:string|null; min_grams?:number|null; max_grams?:number|null; city?:string|null};
type PublicMeal = PublicPrice & {restaurant:string; area:string; image?:string|null};
const foodPlatforms = ["Swiggy", "Zomato", "Toing", "Ownly", "Magicpin", "Restaurant websites"] as const;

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
  if (row.source === "indexed") return "Published price snapshot"+(row.checked_at ? " · "+dateLabel(row.checked_at) : "")+" · Delivery unverified";
  return (pin ? "Web check near " + pin : "Public web price · Delivery unverified") +
    (row.checked_at ? " · " + dateLabel(row.checked_at) : "");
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
  const router = useRouter();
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
  const retailers = Array.from(new Set(rows.map(item => item.vendor)));
  const activeStore = retailers.includes(store) ? store : "";
  const offers = rows.filter(item => !activeStore || item.vendor === activeStore);
  if (sort === "price") offers.sort((a,b) => (a.price ?? Infinity) - (b.price ?? Infinity));
  if (sort === "latest") offers.sort((a,b) => b.observed_at.localeCompare(a.observed_at));
  function startSearch(term: string) {
    setResponse(undefined); setFailure(undefined); setStore("");setChecks({});
    if (term === query) setRetry(value => value + 1);
    else router.push("/compare?" + new URLSearchParams({q:term}), {scroll:false});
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
  function showOffers(vendor: string) {
    setStore(activeStore === vendor ? "" : vendor);
    document.getElementById("grocery-offers")?.focus();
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
    {!!web?.length && <section className="surface phase7-flow" aria-labelledby="public-grocery-prices">
      <div><h2 id="public-grocery-prices">{otherPacks ? "Other published pack sizes" : "Published store prices"}</h2>
        <p className="muted">{otherPacks ? "The exact requested pack was not found. These are alternatives, not the requested size. " : ""}Compare like-sized packs. Historical references are not current prices. Confirm stock, fees and delivery at your address on the retailer’s site.</p></div>
      <ul className="grocery-published-grid">{web.map(row => <li key={row.id} className="grocery-published-card">
        <OfferPicture title={row.title} image={row.image} />
        <span><strong>{row.vendor}</strong><small>{row.title} · {row.pack}</small><small>{row.city ? row.city + " · " : ""}{webScope(row,row.near_pin)}</small></span>
        <span><strong>{cash(row.price)}</strong>{row.pack_quantity && row.pack_unit !== "each" &&
          <small>{cash(Math.round(row.price * 1000 / row.pack_quantity))}/{row.pack_unit === "g" ? "kg" : "L"}</small>}{row.min_grams && row.max_grams && <small>{cash(Math.round(row.price*1000/row.max_grams))}–{cash(Math.round(row.price*1000/row.min_grams))}/kg</small>}</span>
        <a className="text-button" href={row.url} target="_blank" rel="noreferrer" aria-label={"View " + row.vendor + " source for " + row.title}>
          View product <ArrowUpRight size={15} /></a>
      </li>)}</ul>
    </section>}
    {estimate && <QuantityEstimate key={query + estimate.city + estimate.ingredient_id + requestedGrams} estimate={estimate} amount={requestedGrams} />}
    {query && <section className="retailer-shortcuts" aria-label="Retailer prices">
      <div className="section-heading"><div><h2>Check nearby retailers</h2><p className="muted">Open a store to confirm delivery to {location.pincode || "your address"}.</p></div>
        <Link className="text-button" href="/markets"><MapIcon size={17} /> Find local shops</Link></div>
      <ul>{groceryStores.map(([key,vendor]) => {
        const published = web?.find(row => row.vendor === vendor && (row.source !== "historical" || result?.state === "offline"));
        const local = exact.filter(row => row.vendor === vendor && row.price != null && row.available !== false);
        const observed = near.filter(row => row.vendor === vendor && row.price != null);
        const cheapest = (local.length ? local : published ? [] : observed)
          .sort((a,b) => (a.available === false ? 1 : 0) - (b.available === false ? 1 : 0) ||
            (a.price ?? Infinity) - (b.price ?? Infinity))[0];
        const check = checks[key]?.query === query ? checks[key] : undefined;
        const checking = !!check && !check.result && !check.error;
        return <li key={vendor} className="retailer-price-tile">
          <strong>{vendor}</strong>
          {cheapest ? <><span className="retailer-amount">{cash(cheapest.price!)}</span>
            <small>{[cheapest.pack,cheapest.pincode,cheapest.fresh ? "Observed" : dateLabel(cheapest.observed_at)].filter(Boolean).join(" · ")}</small></> :
            published ? <><span className="retailer-amount">{cash(published.price)}</span>
              <small>{published.pack} · {webScope(published,published.near_pin)}</small></> :
            <small aria-live="polite">{checking || (!web && !result) ? "Checking prices…" : check?.error || check?.result?.state === "unavailable" || result?.state === "unavailable"
              ? "Check price in store" : "No price published"}</small>}
          <div className="retailer-tile-actions">
            <button className="text-button" type="button" disabled={checking || loading || result?.state === "offline"}
              onClick={() => cheapest ? showOffers(vendor) : void checkStore(key)}
              aria-pressed={cheapest ? activeStore === vendor : undefined}
              aria-label={(cheapest ? "Filter " : "Look up prices at ") + vendor}>{cheapest ? "Offers" : "Recheck"}</button>
            <a className="icon-button" href={published?.url ?? retailerSearch(vendor,query) ?? undefined} target="_blank" rel="noreferrer"
              aria-label={(published ? "Open product on " : "Search ") + vendor + " for " + query} title={"Open " + vendor + " to verify delivery and price"}><ArrowUpRight size={16} /></a>
          </div>
        </li>;
      })}</ul>
    </section>}
    {webResponse?.error && <p role="status" className="provider-note">{webResponse.error}</p>}
    {query && location.pincode && !result && !error && <p role="status" className="surface">Looking up offers for {query} in {location.pincode}…</p>}
    {error && <div className="retry"><Alert>{error}</Alert><button type="button" className="button secondary" onClick={() => startSearch(query)}>Try again</button></div>}
    {result && !rows.length && <section className="surface phase7-flow" aria-labelledby="grocery-offers">
      <div role="status"><h2 id="grocery-offers">{result.state === "offline" ? "Offline price references" : result.state === "unavailable" ? "Live retailer feeds unavailable" : web?.length ? "No delivery-area observations" : "No matching listings for " + query}</h2>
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
    {!!rows.length && <section aria-labelledby="grocery-offers" className="phase7-flow grocery-offers">
      <div className="section-heading"><div><h2 id="grocery-offers" tabIndex={-1}>{onlyNearby ? `Nearby prices for ${query}` : `${rows.length} offers for ${query}`}</h2>
        <p className="muted">{near.length
          ? "Rewalto shelf observations. Confirm delivery and checkout prices on the retailer’s site."
          : "Rewalto shelf observations · Delivery fees and checkout totals are unverified."}</p></div>
        <div className="commerce-sorts"><label>Retailer<select value={activeStore} onChange={event => setStore(event.target.value)}>
          <option value="">All retailers</option>{retailers.map(vendor => <option key={vendor}>{vendor}</option>)}</select></label>
          <label>Sort<select value={sort} onChange={event => setSort(event.target.value)}><option value="match">Best match</option><option value="price">Pack price</option><option value="latest">Latest observation</option></select></label></div>
      </div>
      <div className="offer-grid">{offers.map((offer, index) => {
        const nearby = offer.pincode !== location.pincode && !!offer.pincode;
        const target = offer.url ?? retailerSearch(offer.vendor, [offer.title, offer.pack].filter(Boolean).join(" "));
        return <article className="surface offer-card grocery-offer" key={offer.id + ":" + index}>
        <div className="offer-top"><OfferPicture key={offer.image} title={offer.title} image={offer.image} /><div><p className="offer-vendor">{offer.vendor}</p><h3>{offer.title}</h3>
          <p className="muted">{[offer.brand, offer.pack].filter(Boolean).join(" · ")}</p></div></div>
        <div className="offer-price"><strong>{offer.price == null ? "Price unavailable" : cash(offer.price)}</strong>
          {offer.price != null && offer.mrp != null && offer.mrp > offer.price && <del>{cash(offer.mrp)}</del>}
          {offer.price != null && offer.pack_quantity && <small>{cash(Math.ceil(offer.price * (offer.pack_unit === "each" ? 1 : 1000) / offer.pack_quantity))}/{offer.pack_unit === "g" ? "kg" : offer.pack_unit === "ml" ? "L" : "item"}</small>}</div>
        <div className="offer-evidence">
          {nearby && <p><MapPin size={15} aria-hidden /> {[offer.area,offer.pincode,offer.distance_km != null &&
            `about ${offer.distance_km.toLocaleString("en-IN", {maximumFractionDigits:1})} km away`].filter(Boolean).join(" · ")}</p>}
          <p>{offer.available === false ? "Out of stock when observed" : offer.available === true ? "In stock when observed" : "Stock unknown"}
            {" · "}{offer.fresh ? "Observed " : "Older price · "}{dateLabel(offer.observed_at)}</p>
        </div>
        <div className="offer-actions">{target && <a className="button secondary offer-link" href={target} target="_blank" rel="noreferrer"
          aria-label={(offer.url ? "Open " : "Search for ") + offer.title + " on " + offer.vendor}>
          {offer.url ? "Open product" : "Search this product"} <ArrowUpRight size={16} /></a>}
          {!nearby && offer.available && offer.price != null && offer.pack_quantity && <button className="button secondary" disabled={lines.length >= 8}
            onClick={() => add(offer)} aria-label={"Add " + offer.title + " from " + offer.vendor + " to basket"}><Plus size={15} /> Add to basket</button>}</div>
      </article>})}</div>
    </section>}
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
  image?:string|null; url?:string|null; label:string; menuPrice?:number; minutes?:number|null; historical?:boolean;
};

function ProviderMark({provider}: {provider:typeof foodPlatforms[number]}) {
  const marks = {Swiggy:"S", Zomato:"z", Toing:"T", Ownly:"O", Magicpin:"m","Restaurant websites":"R"};
  return <span className="provider-mark" data-app={provider.toLowerCase()} aria-hidden>{marks[provider]}</span>;
}

function DeliveryCard({item}: {item:DeliveryOffer}) {
  return <article className="delivery-menu-card">
    <FoodImage food={{name:item.title,image:item.image}} />
    <div className="delivery-menu-copy"><h4>{item.title}</h4>
      <p>{[item.restaurant,item.area].filter(Boolean).join(" · ") || item.provider}</p>
      <div className="delivery-menu-price"><strong>{cash(item.amount)}</strong>
        <span>{item.historical ? "Historical reference" : item.menuPrice == null ? "Menu price" : "Observed checkout"}{item.minutes ? " · " + item.minutes + " min" : ""}</span>
      </div>
      {item.menuPrice != null && <p>Menu subtotal {cash(item.menuPrice)}</p>}
      <p className="muted">{item.label}</p>
      {item.url && <a className="text-button" href={item.url} target="_blank" rel="noreferrer">View menu <ArrowUpRight size={15} /></a>}
    </div>
  </article>;
}

function PreparedSearch({ query, cap }: {query: string; cap: string}) {
  const {location, loading} = useShoppingLocation();
  const router = useRouter();
  const connectionNotice = useSearchParams().get("swiggy");
  const [result, setResult] = useState<Prepared[]>();
  const [entry, setEntry] = useState<"menu" | "checkout">();
  const [vendor,setVendor] = useState("");
  const [swiggy,setSwiggy] = useState(OFFLINE ? "offline" : "checking");
  const [connecting,setConnecting] = useState(false);
  const [connectionError,setConnectionError] = useState("");
  const [revision, setRevision] = useState(0);
  const [active,setActive] = useState<string>("");
  const [budget,setBudget] = useState(cap);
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
  const deliverySearch = {
    Swiggy: "https://www.swiggy.com/search?" + new URLSearchParams({query:query || "restaurants"}),
    Zomato: "https://www.zomato.com/" + (location.city === "Bengaluru" ? "bangalore" : location.city.toLowerCase()) +
      "/delivery?" + new URLSearchParams({q:query || ""}),
    Toing: "https://www.toingit.com/",
    Ownly: "https://ownly.food/",
    Magicpin: "https://magicpin.in/india/" + encodeURIComponent(location.city === "Bengaluru" ? "Bangalore" : location.city) + "/All/",
    "Restaurant websites": "https://www.google.com/maps/search/?" + new URLSearchParams({api:"1",query:(query || "ready meals") + " near " + label}),
  };

  const groups = foodPlatforms.map(provider => {
    const saved = (result ?? []).filter(row => row.vendor.toLowerCase().startsWith(provider.toLowerCase()));
    const offers: DeliveryOffer[] = [
      ...saved.map(row => ({
        id:String(row.id), title:row.title, amount:row.checkout ?? row.price, provider,
        restaurant:row.evidence?.restaurant, image:row.image, url:row.url, minutes:row.minutes,
        menuPrice:row.checkout != null ? row.price : undefined, historical:!row.fresh && row.evidence?.kind !== "live_menu",
        label:(row.evidence?.kind === "live_menu" ? "Connected menu" : row.checkout != null ? "Reviewed checkout" : "Saved observation") + " · " + dateLabel(row.observed_at),
      })),
      ...(web ?? []).filter(row => row.vendor === provider && !saved.some(item =>
        item.title.toLowerCase() === row.title.toLowerCase() && item.evidence?.restaurant?.toLowerCase() === row.restaurant.toLowerCase()
      )).map(row => ({
        id:[row.vendor,row.restaurant,row.title].join(":"), title:row.title, amount:row.price, provider,
        restaurant:row.restaurant, area:row.area, image:row.image, url:row.url,
        historical:row.source === "historical",
        label:row.source === "historical" ? webScope(row) : row.source === "indexed" ? (row.vendor === "Restaurant websites" ? "Restaurant published menu reference" : "Indexed public menu")+(row.checked_at ? " · reviewed "+dateLabel(row.checked_at) : "")+" · Delivery/fees unverified" : "Public menu · " + dateLabel(row.checked_at),
      })),
    ].sort((a,b) => a.amount-b.amount);
    return {provider,offers};
  }).filter(group => group.provider !== "Restaurant websites" || group.offers.length > 0);
  function search(term:string) {
    if (term.trim().length < 2) return;
    router.push("/compare?" + new URLSearchParams({mode:"prepared", q:term.trim().slice(0,80), cap:budget}), {scroll:false});
  }

  return <div className="phase7-flow">
    <section className="surface commerce-search delivery-hero">
      <div className="section-heading"><div><h2>Compare food delivery</h2>
        <p>Find a dish, then see what each app charges.</p></div><LocationButton /></div>
      <form className="commerce-query prepared-query" onSubmit={event => {event.preventDefault();search(query);}}>
        <div><span className="delivery-field-label">Dish or restaurant</span><VisualSearch key={query} scope="dishes"
          label="Search dishes or restaurants" value={query} placeholder="Try chicken biryani or veg thali" onSearch={search} /></div>
        <label>Budget (₹)<input name="cap" type="number" min={1} max={100000} step=".01" value={budget}
          onChange={event => setBudget(event.target.value)} placeholder="Optional" /></label>
        <button className="button secondary" disabled={!query}>Apply budget</button>
      </form>
    </section>
    <section className="delivery-comparison" aria-labelledby="delivery-platforms">
      <div className="section-heading"><div><h2 id="delivery-platforms">Delivery prices by app</h2>
        <p className="muted">Check the restaurant area and compare menu prices before delivery fees.</p></div>
        <button type="button" className="button secondary" onClick={() => setEntry("checkout")}>Import a checkout <ArrowUpRight size={16} /></button>
      </div>
      {OFFLINE && <p className="muted" role="status">Offline: showing saved observations and dated references. Live checkout, account sign-in and delivery availability require internet.</p>}
      <div className="delivery-filter" role="group" aria-label="Filter by delivery app">
        <button type="button" aria-pressed={!active} onClick={() => setActive("")}>All apps</button>
        {groups.map(({provider}) => <button type="button" key={provider} aria-pressed={active === provider}
          onClick={() => setActive(provider)}><ProviderMark provider={provider} />{provider}</button>)}
      </div>
      {!!query && (!web || !result) && !error && <p role="status" className="provider-note">Checking public menus and your saved prices…</p>}
      {webResponse?.error && <p role="status" className="provider-note">{webResponse.error}</p>}
      {groups.filter(group => !active || active === group.provider).map(({provider, offers}) => {
        const historical = offers.filter(item => item.historical);
        const priced = offers.filter(item => !item.historical && (!limit || item.amount <= limit));
        const above = offers.filter(item => !item.historical && limit && item.amount > limit);
        const matched = priced.length > 0 || above.length > 0;
        const appUrl = (priced[0] ?? above[0] ?? historical[0])?.url ?? deliverySearch[provider];
        return <section key={provider} className="surface delivery-app" data-app={provider.toLowerCase()} aria-label={provider + " prices"}>
          <div className="delivery-app-heading">
            <ProviderMark provider={provider} />
            <div><h3>{provider}</h3><p>{!query ? "Search a dish to find prices" : priced.length
              ? (priced.length === 1 ? "1 price" : priced.length + " prices") + (limit ? " within budget" : "")
              : above.length ? "Matching dishes above your budget" : (!web || !result) && !error ? "Checking prices…" : historical.length ? "Historical reference prices only" : provider === "Zomato" ? "Account API requires Zomato approval" : provider === "Swiggy" && swiggy === "offline" ? "Offline: live account connection disabled" : provider === "Swiggy" && swiggy === "approval_required" ? "Account connection requires Swiggy approval" : provider === "Swiggy" && swiggy === "deployment_not_ready" ? "Secure hosted connection not ready" :
              provider === "Toing" || provider === "Ownly" ? "Check prices in the app" : "No matching price found"}</p></div>
            <a className="text-button" href={appUrl} target="_blank" rel="noreferrer">Open {provider} <ArrowUpRight size={15} /></a>
          </div>
          {!!priced.length && <div className="delivery-offers">{priced.map(item => <DeliveryCard key={item.id} item={item} />)}</div>}
          {!!above.length && <details className="delivery-over-budget"><summary>{above.length} {above.length === 1 ? "price" : "prices"} above {cash(limit!)}</summary>
            <div className="delivery-offers">{above.map(item => <DeliveryCard key={item.id} item={item} />)}</div></details>}
          {!!historical.length && <details className="delivery-over-budget" open={!(priced.length || above.length)}><summary>{historical.length} historical {historical.length === 1 ? "reference" : "references"} · Verify current prices</summary>
            <p className="muted">These older prices are not included in the current budget comparison. Stock, fees and delivery are unverified.</p>
            <div className="delivery-offers">{historical.map(item => <DeliveryCard key={item.id} item={item} />)}</div></details>}
          {!OFFLINE && provider === "Swiggy" && ["approval_required","deployment_not_ready"].includes(swiggy) && <p className="muted">A personal sign-in can be offered after Swiggy approves this app and secure hosted OAuth is ready. Until then, verify the menu directly or record your reviewed checkout.</p>}
          {!OFFLINE && provider === "Swiggy" && swiggy === "status_unavailable" && <p className="muted">Could not check account connection. Try again when the service is available.</p>}
          <div className="delivery-app-actions">
            {!OFFLINE && provider === "Swiggy" && swiggy === "connect" && <button type="button" className="button secondary"
              disabled={connecting} onClick={() => void connect()}>{connecting ? "Connecting…" : "Connect Swiggy"}</button>}
            {!OFFLINE && provider === "Swiggy" && ["connected","needs_location","unavailable"].includes(swiggy) && <button type="button" className="text-button" onClick={() => void disconnect()}>Disconnect Swiggy</button>}
            {(!matched || active) && <button type="button" className="text-button" onClick={() => {setVendor(provider);setEntry("menu");}}>
              <Plus size={16} /> Record {provider} price</button>}
          </div>
        </section>;
      })}
    </section>
    {(connectionError || connectionNotice === "failed") && <Alert>{connectionError || "Swiggy sign-in could not finish. Connect again to retry."}</Alert>}
    {error && <Alert>{error}</Alert>}
    <section className="surface prepared-actions"><h2>Continue your search</h2>
      {revision > 0 && <p role="status">Private observation saved.</p>}
      <p className="muted">Import a checkout screenshot to compare total costs, including fees. Swiggy and Zomato live account connections require provider approval. Use the provider link or record a private reviewed price meanwhile.</p>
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
      {modes.map(({key,name,icon:Icon}) => <Link key={key} aria-current={mode === key ? "page" : undefined} href={key === "groceries" ? "/compare" : "/compare?mode=" + key}><Icon size={17} /> {name}</Link>)}
      <Link href="/markets"><MapIcon size={17} /> Local markets</Link>
    </nav>
    {mode === "groceries" && <GrocerySearch key={location.pincode} query={query} amount={amount} account={account} />}
    {mode === "prepared" && <PreparedSearch key={[location.city,location.area,location.pincode,query,cap].join("|")} query={query} cap={cap} />}
    {mode === "meal" && <ComparisonPage city={city} usualMinutes={usualMinutes} />}
    <Link className="text-button" href="/photo-credits" target="_blank">Photo credits <ArrowUpRight size={14} /></Link>
  </div>;
}
