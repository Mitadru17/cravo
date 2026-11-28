"use client";

import { ArrowUpRight, LocateFixed, MapPin, Navigation, Search, Store } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Alert, AsyncForm, Blank } from "./common";
import { api, cash, dateLabel } from "./data";
import { LocationButton, useShoppingLocation } from "./shopping-location";
import { VisualSearch } from "./visual-search";
import { FoodImage } from "./food-image";

const MarketMap = dynamic(() => import("./market-map"), {ssr:false, loading: () => <div className="market-map map-placeholder" role="status">Opening map…</div>});
export type MarketPoint = {lat:number;lon:number};
export type MarketPlace = MarketPoint & {id:string;name:string;category:string;address:string;hours:string;url:string;distance:number};
type MarketResult = {places:MarketPlace[];centre:MarketPoint;scope:string;source:string};
type MarketPrice = {name:string; market:string; variety?:string; kind:string; date:string; paise_per_kg:number; url:string; provider:string; low?:number;high?:number};

export function MarketsPage() {
  const {location, loading} = useShoppingLocation();
  const locationKey = [location.city,location.pincode,location.area,location.point?.lat,location.point?.lon].join("/");
  return <Markets key={locationKey} loading={loading} city={location.city} />;
}

function Markets({ loading, city }: {loading:boolean;city:string}) {
  const [radius,setRadius] = useState("5000");
  const [category,setCategory] = useState("");
  const [shopQuery,setShopQuery] = useState("");
  const [limit,setLimit] = useState(8);
  const [mapVisible,setMapVisible] = useState(true);
  const [point,setPoint] = useState<MarketPoint>();
  const [moved,setMoved] = useState<MarketPoint>();
  const [result,setResult] = useState<MarketResult>();
  const [selected,setSelected] = useState("");
  const [error,setError] = useState("");
  const [pending,setPending] = useState(false);
  const [attempt,setAttempt] = useState(0);
  const [produce,setProduce] = useState("");
  const [prices,setPrices] = useState<{items:MarketPrice[];status:string}>();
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

  const terms = shopQuery.trim().toLocaleLowerCase().split(/\s+/);
  const visible = result?.places.filter(place => (!category || place.category === category) &&
    terms.every(term => `${place.name} ${place.address}`.toLocaleLowerCase().includes(term))) ?? [];
  const shown = Math.max(limit, visible.findIndex(place => place.id === selected) + 1);
  const categories = [...new Set(result?.places.map(place => place.category))].sort();
  const canSearch = moved && result && Math.hypot(moved.lat-result.centre.lat,moved.lon-result.centre.lon) > 0.001;
  return <div className="phase7-flow markets-page">
    <section className="surface phase7-flow market-directory">
      <div className="section-heading"><div><h2>Find a shop nearby</h2><p className="muted">Kirana stores, produce shops and supermarkets around your shopping location.</p></div><LocationButton /></div>
      <div className="market-controls">
        {result && <div className="market-name-search"><VisualSearch scope="shops" label="Search nearby shops" value={shopQuery}
          choices={result.places.map(place => ({...place,search:place.name + " " + place.address,detail:place.address || place.category}))}
          onPick={place => {setShopQuery(place.name);setSelected(place.id);setLimit(8);}}
          onSearch={term => {setShopQuery(term);setLimit(8);}} /></div>}
        <label>Distance<select value={radius} onChange={event => {setPending(true);setRadius(event.target.value);}}>
          <option value="1000">Within 1 km</option><option value="2500">Within 2.5 km</option><option value="5000">Within 5 km</option>
        </select></label>
        {result && <button className="button secondary" type="button" aria-pressed={!mapVisible} onClick={() => setMapVisible(!mapVisible)}>
          {mapVisible ? "List only" : "Show map"}</button>}
        {mapVisible && <button className="button secondary" type="button" disabled={pending || !canSearch}
          onClick={() => {setPending(true);setPoint(moved);}}><Search size={16} /> Search map area</button>}
        {point && <button type="button" className="text-button" onClick={() => {setPending(true);setPoint(undefined);}}><LocateFixed size={16} /> Back to my area</button>}
      </div>
      {error && <div className="retry"><Alert>{error}</Alert><button type="button" className="button secondary" onClick={() => {setPending(true);setError("");setAttempt(attempt+1);}}>Retry map search</button></div>}
      {(!result || pending) && !error && <p role="status">Looking for food shops around {city}…</p>}
      {result && <>
        {categories.length > 1 && <div className="market-categories" aria-label="Filter shop type">
          {[["", "All shops"], ...categories.map(name => [name, name === "Kirana or convenience shop" ? "Kirana & convenience" : name])].map(([value,label]) =>
            <button key={value} type="button" aria-pressed={category === value}
              onClick={() => {setCategory(value);setLimit(8);}}>{label}</button>)}
        </div>}
        <div className={"market-layout" + (mapVisible ? "" : " market-list-only")}>
          <div className="market-list">
            <p role="status" className="market-count">{visible.length} {visible.length === 1 ? "shop" : "shops"} · Nearest first</p>
            <ul>{visible.slice(0,shown).map(place => <li key={place.id} className="market-stop">
              <button type="button" onClick={() => {if (mapVisible) onSelect(place.id);else setSelected(selected === place.id ? "" : place.id);}}
                aria-pressed={selected === place.id}>
                <Store size={20} aria-hidden /><span><strong>{place.name}</strong><small>{place.category} · {place.distance < 1 ?
                  Math.round(place.distance*1000) + " m" : place.distance.toFixed(1) + " km"}</small>
                  {place.address && <small>{place.address}</small>}</span>
              </button>
              <a className="text-button market-directions" href={"https://www.google.com/maps/dir/?" + new URLSearchParams({api:"1",destination:place.lat + "," + place.lon})}
                target="_blank" rel="noreferrer" aria-label={"Get directions to " + place.name}><Navigation size={16} aria-hidden /> Directions</a>
              {selected === place.id && <div className="market-active">
                {place.hours && <span>Mapped hours · {place.hours}</span>}
                <a className="text-button" href={place.url} target="_blank" rel="noreferrer">View on OpenStreetMap <ArrowUpRight size={15} /></a>
              </div>}
            </li>)}</ul>
            {visible.length > shown && <button type="button" className="button secondary" onClick={() => setLimit(shown+8)}>Show more shops</button>}
            {!visible.length && <p>No shops match these filters. Try another shop type, a wider distance or a different area.</p>}
          </div>
          {mapVisible && <MarketMap centre={result.centre} zoom={radius === "5000" ? 13 : 14}
            places={visible} selected={selected} onSelect={onSelect} onMove={setMoved} />}
        </div>
        <p className="muted market-source"><MapPin size={15} /> {result.source} · Distances are approximate straight-line estimates.</p>
      </>}
    </section>
    <section className="surface phase7-flow"><div><h2>Look up regional produce prices</h2>
      <p className="muted">Retail and wholesale observations are listed separately. Map markers show shop locations.</p></div>
      <AsyncForm className="commerce-query market-price-query" action={async () => {
        setPrices(await api("food/location/prices?" + new URLSearchParams({q:produce})));
      }}>{busy => <><VisualSearch scope="ingredients" label="Search regional produce" value={produce}
        placeholder="Tomato, potato or onion" onSearch={term => setProduce(term.slice(0,80))} />
        <button className="button primary" disabled={busy || produce.length < 2}><Search size={16} /> {busy ? "Searching…" : "Find regional prices"}</button></>}</AsyncForm>
      {prices?.status && <p role="status">{prices.status}</p>}
      {prices && (prices.items.length ? <ul className="work-rows">{prices.items.map((row,index) => <li key={row.url + index} className="public-price-row">
        <FoodImage food={row} ingredient /><span><strong>{row.name} · {row.market}</strong><small>{row.variety && row.variety + " · "}{row.kind} · {row.provider === "agmarknet" ? "AGMARKNET" : "Open Prices"} · {dateLabel(row.date)}</small></span>
        <span><strong>{cash(row.paise_per_kg)}/kg</strong>{row.low != null && row.high != null && <small>{cash(row.low)}–{cash(row.high)}/kg</small>}</span>
        <a className="text-button" href={row.url} target="_blank" rel="noreferrer">Source <ArrowUpRight size={15} /></a></li>)}</ul> :
        <Blank title="No dated price observations for this search"><Link href="/compare">Check online grocery packs</Link></Blank>)}
    </section>
  </div>;
}
