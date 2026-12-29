"use client";

import { OFFLINE } from "./offline";

import { ArrowUpRight, LocateFixed, MapPin, Navigation, Search, Store } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { Alert, AsyncForm, Blank } from "./common";
import { api, cash, dateLabel } from "./data";
import { LocationButton, useShoppingLocation } from "./shopping-location";
import { VisualSearch } from "./visual-search";
import { FoodImage } from "./food-image";
import { googleEmbedUrl } from "./google-maps";

// Browser-visible, website-restricted Maps Embed API key only.
const GOOGLE_EMBED_KEY = OFFLINE ? "" : process.env.NEXT_PUBLIC_GOOGLE_MAPS_EMBED_KEY?.trim() || "";
const MarketMap = dynamic(() => import("./market-map"), {ssr:false, loading: () => <div className="market-map map-placeholder" role="status">Opening map…</div>});
export type MarketPoint = {lat:number;lon:number};
export type MarketPlace = MarketPoint & {id:string;name:string;category:string;group?: "groceries" | "eateries";address:string;hours:string;url:string;distance:number};
type MarketResult = {places:MarketPlace[];centre:MarketPoint;scope:string;source:string;coverage?:string};
type MarketPrice = {name:string; market:string; variety?:string; kind:string; date:string; paise_per_kg:number; url:string; provider:string; low?:number;high?:number};
type MarketEstimate = {ingredient:string; ingredient_id:string; city:string; date:string; paise_per_kg:number; source:string;modelled:boolean};
type MarketPrices = {items:MarketPrice[];status:string;estimate?:MarketEstimate|null;shop_types?:string[]};

export function MarketsPage() {
  const {location, loading} = useShoppingLocation();
  const params = useSearchParams();
  const initialQuery = (params.get("q") ?? "").trim().slice(0,80);
  const initialGrams = Math.min(50000,Math.max(1,Math.floor(Number(params.get("required_g")) || 500)));
  const locationKey = [location.city,location.pincode,location.area,location.point?.lat,location.point?.lon,initialQuery,initialGrams].join("/");
  return <Markets key={locationKey} loading={loading} city={location.city} area={location.area} pincode={location.pincode}
    initialQuery={initialQuery} initialGrams={initialGrams} />;
}

const EATERIES = new Set(["Restaurant", "Fast food", "Café", "Food court", "Canteen", "Ice cream shop"]);
const marketGroups = [
  ["", "All food places", "food shops and restaurants"],
  ["groceries", "Groceries & markets", "grocery stores and supermarkets"],
  ["eateries", "Restaurants & cafés", "restaurants and cafés"],
] as const;
const googleSearch = (query:string) => "https://www.google.com/maps/search/?" + new URLSearchParams({api:"1",query});

function GoogleMap({query, centre, zoom}: {query:string;centre?:MarketPoint;zoom:number}) {
  if (OFFLINE) return null;
  return <div className="market-google-wrap">
    <iframe className="market-map market-google-map" title="Google Maps search results" loading="lazy" allowFullScreen
      referrerPolicy="strict-origin-when-cross-origin" src={googleEmbedUrl(GOOGLE_EMBED_KEY,query,zoom,centre)} />
    <p className="muted">Google Maps shows its own search results. Cravo’s list is sourced separately from OpenStreetMap.</p>
  </div>;
}

function Markets({ loading, city, area, pincode, initialQuery, initialGrams }: {loading:boolean;city:string;area:string;pincode:string;initialQuery:string;initialGrams:number}) {
  const [radius,setRadius] = useState("5000");
  const [category,setCategory] = useState("");
  const [kind,setKind] = useState(initialQuery ? "groceries" : "");
  const [shopQuery,setShopQuery] = useState("");
  const [limit,setLimit] = useState(8);
  const [mapVisible,setMapVisible] = useState(!OFFLINE);
  const [mapProvider,setMapProvider] = useState<"google" | "osm">(GOOGLE_EMBED_KEY ? "google" : "osm");
  const [point,setPoint] = useState<MarketPoint>();
  const [moved,setMoved] = useState<MarketPoint>();
  const [result,setResult] = useState<MarketResult>();
  const [selected,setSelected] = useState("");
  const [error,setError] = useState("");
  const [pending,setPending] = useState(false);
  const [attempt,setAttempt] = useState(0);
  const [produce,setProduce] = useState(initialQuery);
  const [grams,setGrams] = useState(initialGrams);
  const [prices,setPrices] = useState<MarketPrices>();
  const [priceError,setPriceError] = useState("");
  const [autoPending,setAutoPending] = useState(initialQuery.length >= 2);
  const onSelect = useCallback((id: string) => setSelected(id), []);

  useEffect(() => {
    if (loading) return;
    const stop = new AbortController();
    const params = new URLSearchParams({radius});
    if (point) {
      params.set("lat",point.lat.toFixed(3)); params.set("lon",point.lon.toFixed(3));
    }
    api<MarketResult>("food/location/markets?" + params, "GET", undefined, stop.signal)
      .then(value => {setResult(value);setSelected("");setLimit(8);setError("");})
      .catch(error => {if (!stop.signal.aborted) setError(error.message);})
      .finally(() => {if (!stop.signal.aborted) setPending(false);});
    return () => stop.abort();
  }, [point,radius,loading,attempt]);

  useEffect(() => {
    if (loading || initialQuery.length < 2) return;
    const stop = new AbortController();
    api<MarketPrices>("food/location/prices?" + new URLSearchParams({q:initialQuery}),"GET",undefined,stop.signal)
      .then(value => {setPrices(value);setPriceError("");})
      .catch(error => {if (!stop.signal.aborted) setPriceError(error.message);})
      .finally(() => {if (!stop.signal.aborted) setAutoPending(false);});
    return () => stop.abort();
  }, [initialQuery,loading]);
  const likelyTypes = prices?.shop_types ?? [];
  const isLikely = (place:MarketPlace) => likelyTypes.includes(place.category);
  const terms = shopQuery.trim().toLocaleLowerCase().split(/\s+/);
  const groupOf = (place:MarketPlace) => place.group || (EATERIES.has(place.category) ? "eateries" : "groceries");
  const grouped = (result?.places ?? []).filter(place => !kind || groupOf(place) === kind);
  const visible = grouped.filter(place => (!category || place.category === category) &&
    terms.every(term => `${place.name} ${place.address}`.toLocaleLowerCase().includes(term)))
    .sort((left,right) => (Number(isLikely(right))-Number(isLikely(left))) || left.distance-right.distance);
  const shown = Math.max(limit, visible.findIndex(place => place.id === selected) + 1);
  const categories = [...new Set(grouped.map(place => place.category))].sort();
  const googleArea = result?.scope === "visible area" || result?.scope === "detected area"
    ? result.centre.lat + "," + result.centre.lon
    : [area, city, pincode, "India"].filter(Boolean).join(", ");
  const likelyGoogleQuery = kind === "groceries" && likelyTypes.length ? (likelyTypes.includes("Produce shop") ? "greengrocers and supermarkets" : likelyTypes.includes("Meat shop") ? "butcher shops and supermarkets" : likelyTypes.includes("Fish shop") ? "fish shops and supermarkets" : "kirana grocery stores and supermarkets") : "";
  const googleQuery = [shopQuery.trim() || category || likelyGoogleQuery || marketGroups.find(([value]) => value === kind)?.[2] || "food places", "near", googleArea].join(" ");
  const selectedPlace = visible.find(place => place.id === selected);
  const embedQuery = selectedPlace ? selectedPlace.name + " " + selectedPlace.lat + "," + selectedPlace.lon : googleQuery;
  const zoom = radius === "5000" ? 13 : radius === "2500" ? 14 : 15;
  const googleActive = !OFFLINE && Boolean(GOOGLE_EMBED_KEY) && mapProvider === "google";
  const canSearch = moved && result && Math.hypot(moved.lat-result.centre.lat,moved.lon-result.centre.lon) > 0.001;
  return <div className="phase7-flow markets-page">
    <section className="surface phase7-flow" aria-label="Local market price estimate"><div><h2>Estimate a local grocery purchase</h2>
      <p className="muted">Pick an ingredient and quantity. A regional planning estimate can help compare a kirana visit with online grocery packs; no individual store price or stock is guaranteed.</p></div>
      <AsyncForm className="commerce-query market-price-query" action={async () => {
        setPriceError("");
        const value = await api<MarketPrices>("food/location/prices?" + new URLSearchParams({q:produce}));
        setPrices(value);setKind("groceries");setCategory("");setShopQuery("");setLimit(8);
      }}>{busy => <><VisualSearch scope="ingredients" label="Search regional produce" value={produce}
        placeholder="Tomato, potato or onion" onSearch={term => setProduce(term.slice(0,80))} />
        <label>Quantity (g)<input type="number" min={1} max={50000} value={grams} onChange={event=>setGrams(Math.min(50000,Math.max(1,Math.floor(Number(event.target.value)||1))))} /></label>
        <button className="button primary" disabled={busy || autoPending || produce.length < 2}><Search size={16} /> {busy || autoPending ? "Searching…" : "Find regional prices"}</button></>}</AsyncForm>
      {priceError && <Alert>{priceError}</Alert>}
      {prices?.status && <p role="status">{prices.status}</p>}
      {prices?.estimate && <div className="surface grocery-estimate" aria-label="Quantity estimate">
        <div className="grocery-estimate-summary"><div className="pack-picture"><FoodImage food={{name:prices.estimate.ingredient}} ingredient /></div>
          <div><span className="grocery-estimate-tag">Regional planning estimate · {prices.estimate.city}</span><h3>{prices.estimate.ingredient}</h3><p>{cash(prices.estimate.paise_per_kg)}/kg</p></div>
          <div className="grocery-estimate-total" aria-live="polite"><small>Estimated for {grams} g</small><strong>{cash(Math.round(prices.estimate.paise_per_kg*grams/1000))}</strong></div>
        </div>
        <p className="muted">{prices.estimate.source} · {dateLabel(prices.estimate.date)}. {prices.estimate.modelled ? "Sample budget model, not measured store data." : "Dated regional or public pack benchmark, not an individual shop quotation."}</p>
      </div>}
      {prices && !prices.estimate && <Blank title="No verified regional estimate for this ingredient"><Link href="/compare">Check available online grocery packs</Link></Blank>}
      {likelyTypes.length > 0 && <p className="muted">Likely shop types: {likelyTypes.join(", ")}. Ask the shop to confirm price and stock; suggested places are not live inventory.</p>}
      {!!prices?.items.length && <details><summary>View dated retail and wholesale observations</summary><ul className="work-rows">{prices.items.map((row,index) => <li key={row.url + index} className="public-price-row">
        <FoodImage food={row} ingredient /><span><strong>{row.name} · {row.market}</strong><small>{row.variety && row.variety + " · "}{row.kind} · {row.provider === "agmarknet" ? "AGMARKNET" : "Open Prices"} · {dateLabel(row.date)}</small></span>
        <span><strong>{cash(row.paise_per_kg)}/kg</strong>{row.low != null && row.high != null && <small>{cash(row.low)}–{cash(row.high)}/kg</small>}</span>
        <a className="text-button" href={row.url} target="_blank" rel="noreferrer">Source <ArrowUpRight size={15} /></a></li>)}</ul></details>}
    </section>
    <section className="surface phase7-flow market-directory">
      <div className="section-heading"><div><h2>Local food places</h2><p className="muted">Find kirana stores, produce markets, restaurants, cafés and canteens around your selected area.</p></div><LocationButton /></div>
      <div className="market-controls">
        {result && <div className="market-name-search"><VisualSearch scope="shops" label="Search nearby food places" value={shopQuery}
          choices={grouped.map(place => ({...place,search:place.name + " " + place.address,detail:place.address || place.category}))}
          onPick={place => {setShopQuery(place.name);setSelected(place.id);setCategory("");setLimit(8);}}
          onSearch={term => {setShopQuery(term);setLimit(8);}} /></div>}
        <label>Distance<select value={radius} onChange={event => {setPending(true);setRadius(event.target.value);}}>
          <option value="1000">Within 1 km</option><option value="2500">Within 2.5 km</option><option value="5000">Within 5 km</option>
        </select></label>
        {GOOGLE_EMBED_KEY && <label>Map provider<select aria-label="Map provider" value={mapProvider} onChange={event => {
          setMapProvider(event.target.value === "google" ? "google" : "osm");setSelected("");setMoved(undefined);
        }}><option value="google">Google Maps</option><option value="osm">OpenStreetMap</option></select></label>}
        {!OFFLINE && <a className="button secondary" href={googleSearch(googleQuery)} target="_blank" rel="noreferrer"><MapPin size={16} /> {googleActive ? "Open Google Maps" : "Search Google Maps"} <ArrowUpRight size={14} /></a>}
        {!OFFLINE && result && <button className="button secondary" type="button" aria-pressed={!mapVisible} onClick={() => setMapVisible(!mapVisible)}>
          {mapVisible ? "List only" : "Show map"}</button>}
        {mapVisible && !googleActive && <button className="button secondary" type="button" disabled={pending || !canSearch}
          onClick={() => {setPending(true);setPoint(moved);}}><Search size={16} /> Search map area</button>}
        {point && <button type="button" className="text-button" onClick={() => {setPending(true);setPoint(undefined);}}><LocateFixed size={16} /> Back to my area</button>}
      </div>
      {OFFLINE && <p role="status" className="muted">Offline map: live maps and directions need internet. Showing the bundled mapped-place list and its source attribution where available.</p>}
      {error && <div className="retry"><Alert>{error}</Alert><button type="button" className="button secondary" onClick={() => {setPending(true);setError("");setAttempt(attempt+1);}}>Retry map search</button></div>}
      {(!result || pending) && !error && <p role="status">Looking for mapped food places around {city}…</p>}
      {!result && !loading && googleActive && mapVisible && <GoogleMap query={googleQuery} zoom={zoom} />}
      {result && <>
        <div className="market-categories" aria-label="Filter food place group">
          {marketGroups.map(([value,label]) => <button key={value} type="button" aria-pressed={kind === value}
            onClick={() => {setKind(value);setCategory("");setLimit(8);setSelected("");}}>{label}</button>)}
        </div>
        <p className="muted market-coverage">{result.coverage || "Coverage is partial; restaurants and shops may be missing."} {OFFLINE ? "Local mapped records only; coverage is incomplete." : googleActive ? "The embedded Google Maps search is independent; Cravo’s list uses OpenStreetMap." : GOOGLE_EMBED_KEY ? "Use the map-provider selector to switch to embedded Google Maps." : "Embedded Google Maps is not configured. The interactive map uses OpenStreetMap; you can also search Google Maps separately."}</p>
        {categories.length > 1 && <div className="market-categories" aria-label="Filter specific place type">
          {[["", "All types"], ...categories.map(name => [name, name === "Kirana or convenience shop" ? "Kirana & convenience" : name])].map(([value,label]) =>
            <button key={value} type="button" aria-pressed={category === value}
              onClick={() => {setCategory(value);setLimit(8);}}>{label}</button>)}
        </div>}
        <div className={"market-layout" + (mapVisible ? "" : " market-list-only")}>
          <div className="market-list">
            <p role="status" className="market-count">{visible.length} {visible.length === 1 ? "mapped place" : "mapped places"} · {likelyTypes.length ? "Suggested shop types first" : "Nearest first"}</p>
            <ul>{visible.slice(0,shown).map(place => <li key={place.id} className="market-stop">
              <button type="button" onClick={() => {if (mapVisible) onSelect(place.id);else setSelected(selected === place.id ? "" : place.id);}}
                aria-pressed={selected === place.id}>
                <Store size={20} aria-hidden /><span><strong>{place.name}</strong><small>{place.category} · {place.distance < 1 ?
                  Math.round(place.distance*1000) + " m" : place.distance.toFixed(1) + " km"}</small>
                  {place.address && <small>{place.address}</small>}{isLikely(place) && <small>Likely shop type · stock unverified</small>}</span>
              </button>
              {!OFFLINE && <a className="text-button market-directions" href={"https://www.google.com/maps/dir/?" + new URLSearchParams({api:"1",destination:place.lat + "," + place.lon})}
                target="_blank" rel="noreferrer" aria-label={"Get directions to " + place.name}><Navigation size={16} aria-hidden /> Directions</a>}
              {selected === place.id && <div className="market-active">
                {place.hours && <span>Mapped hours · {place.hours}</span>}
                {OFFLINE ? <small>Coordinates: {place.lat.toFixed(4)}, {place.lon.toFixed(4)} · Maps require internet.</small> : <>
                  <a className="text-button" href={place.url} target="_blank" rel="noreferrer">View on OpenStreetMap <ArrowUpRight size={15} /></a>
                  <a className="text-button" href={googleSearch(place.name + " " + place.lat + "," + place.lon)}
                    target="_blank" rel="noreferrer">Find this place on Google Maps <ArrowUpRight size={15} /></a></>}
              </div>}
            </li>)}</ul>
            {visible.length > shown && <button type="button" className="button secondary" onClick={() => setLimit(shown+8)}>Show more places</button>}
            {!visible.length && <p>No mapped places match these filters. This does not mean there are none nearby. {OFFLINE ? "Try another local area." : "Try Google Maps or another area."}</p>}
          </div>
          {!OFFLINE && mapVisible && (googleActive ? <GoogleMap query={embedQuery} centre={selectedPlace ?? result.centre} zoom={zoom} /> :
            <MarketMap centre={result.centre} zoom={zoom}
              places={visible} selected={selected} onSelect={onSelect} onMove={setMoved} />)}
        </div>
        <p className="muted market-source"><MapPin size={15} /> {result.source} · {result.scope} · Distances are approximate straight-line estimates. {OFFLINE && <>OpenStreetMap contributors · <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">Attribution (opens online)</a></>}</p>
      </>}
    </section>
  </div>;
}
