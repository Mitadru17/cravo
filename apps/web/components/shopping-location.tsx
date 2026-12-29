"use client";

import { OFFLINE } from "./offline";

import { LocateFixed, MapPin } from "lucide-react";
import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { Alert, AsyncForm, Modal } from "./common";
import { api, cities, type Profile } from "./data";

export type ShoppingLocation = {
  city: Profile["city"]; area: string; pincode: string; state: string; country?: string;
  source: "manual" | "openstreetmap"; updated_at?: string | null; pincode_approximate?:boolean;
  point: {lat: number; lon: number; accuracy: number | null} | null;
  previous?: ShoppingLocation | null;
};

export function DetectLocation({ onDetected, automatic = false }: {onDetected: (value: ShoppingLocation) => void; automatic?:boolean}) {
  const [status, setStatus] = useState("");
  const [waiting, setWaiting] = useState(false);
  const locate = useCallback(() => {
    setStatus("");
    if (OFFLINE) {setStatus("Automatic location requires internet. Choose your city and pincode manually.");return;}
    if (!navigator.geolocation) {
      setStatus("This browser cannot share its location. Choose your city and pincode below.");
      return;
    }
    setWaiting(true);
    navigator.geolocation.getCurrentPosition(async ({coords}) => {
      try {
        onDetected(await api<ShoppingLocation>("food/location/resolve", "POST", {
          lat: Number(coords.latitude.toFixed(3)), lon: Number(coords.longitude.toFixed(3)),
          accuracy: Math.min(100000, Math.ceil(coords.accuracy)),
        }));
      } catch (error) {
        setStatus(error instanceof Error ? error.message : "Location lookup failed. Enter your location manually.");
      } finally { setWaiting(false); }
    }, error => {
      setWaiting(false);
      setStatus(error.code === 1 ? "Location permission is off. You can enter your location manually." :
        "Your location could not be determined. Retry or enter it manually.");
    }, {enableHighAccuracy:true, timeout:10000, maximumAge:60000});
  }, [onDetected]);
  useEffect(() => {
    if (OFFLINE || !automatic || !navigator.permissions) return;
    let active = true;
    navigator.permissions.query({name:"geolocation"}).then(permission => {
      if (active && permission.state === "granted") locate();
    }).catch(() => undefined);
    return () => {active = false;};
  }, [automatic, locate]);
  if (OFFLINE) return <p className="muted">Offline: select your city and pincode manually.</p>;
  return <div className="location-detect">
    <button type="button" className="button secondary" onClick={locate} disabled={waiting}>
      <LocateFixed size={17} />{waiting ? "Finding your area…" : "Use my current location"}
    </button>
    <small>Cravo uses an approximate position to find your area and pincode.</small>
    {status && <Alert>{status}</Alert>}
  </div>;
}

const LocationContext = createContext<{location: ShoppingLocation; edit: () => void; loading: boolean} | null>(null);

export function useShoppingLocation() {
  const value = useContext(LocationContext);
  if (!value) throw new Error("Shopping location is only available in the signed-in workspace.");
  return value;
}

type PinMatch = {area:string;pincode:string};

function PostalFields({ draft, onPick }: {draft:ShoppingLocation;onPick:(match:PinMatch)=>void}) {
  const [area, setArea] = useState(draft.area);
  const [enteredPin, setEnteredPin] = useState<string>();
  const [result, setResult] = useState<{term:string;items:PinMatch[]}>();
  const term = area.trim();
  const matches = term !== draft.area && result?.term === term ? result.items : [];
  const pincode = enteredPin ?? (matches.length === 1 ? matches[0].pincode : term === draft.area ? draft.pincode : "");
  useEffect(() => {
    if (term.length < 2 || term === draft.area) return;
    const stop = new AbortController();
    const timer = window.setTimeout(() => {
      api<PinMatch[]>("food/location/pincodes?" + new URLSearchParams({city:draft.city,q:term}), "GET", undefined, stop.signal)
        .then(items => setResult({term,items})).catch(() => undefined);
    }, 180);
    return () => {window.clearTimeout(timer);stop.abort();};
  }, [draft.city, draft.area, term]);
  return <>
    <div className="fields">
      <label>Neighbourhood<input name="area" maxLength={80} value={area}
        onChange={event => setArea(event.target.value)} placeholder="e.g. RR Nagar" /></label>
      <label>Delivery pincode<input name="pincode" inputMode="numeric" autoComplete="postal-code" maxLength={6}
        pattern="[1-9][0-9]{5}" value={pincode} onChange={event => setEnteredPin(event.target.value)} placeholder="e.g. 560098" /></label>
    </div>
    {!!matches.length && <ul className="postal-matches" aria-label="Matching neighbourhoods">
      {matches.map(match => <li key={match.pincode}><button className="button secondary" type="button"
        onClick={() => onPick(match)}><MapPin size={16} aria-hidden /> {match.area} · {match.pincode}</button></li>)}
    </ul>}
  </>;
}

export function ShoppingLocationProvider({ city, children, onSaved }: {
  city: Profile["city"]; children: React.ReactNode; onSaved: () => Promise<unknown>;
}) {
  const fallback: ShoppingLocation = {city, area:"", pincode:"", state:"", source:"manual", point:null};
  const [selected, setSelected] = useState<ShoppingLocation>();
  const [draft, setDraft] = useState<ShoppingLocation>();
  const [loading, setLoading] = useState(true);
  const [locationError,setLocationError] = useState("");
  const location = selected?.city === city ? selected : fallback;
  const previous = location.previous;
  useEffect(() => {
    let pending: AbortController;
    let timer = 0;
    function refresh() {
      window.clearTimeout(timer);
      pending?.abort();
      const stop = new AbortController();
      pending = stop;
      timer = window.setTimeout(()=>{
        if (pending !== stop || stop.signal.aborted) return;
        setLoading(false);
        setLocationError("Could not refresh your shopping location. The last saved location or profile city is shown.");
        stop.abort();
      },15000);
      const activeTimer = timer;
      api<ShoppingLocation>("food/location", "GET", undefined, stop.signal)
        .then(value=>{if (!stop.signal.aborted) {setSelected(value);setLocationError("");}})
        .catch(()=>{if (!stop.signal.aborted) setLocationError("Could not refresh your shopping location. You can retry or enter the area manually.");})
        .finally(()=>{window.clearTimeout(activeTimer);if (!stop.signal.aborted) setLoading(false);});
    }
    refresh();
    window.addEventListener("cravo-location", refresh);
    return () => {window.clearTimeout(timer);pending.abort();window.removeEventListener("cravo-location", refresh);};
  }, [city]);

  return <LocationContext value={{location, edit: () => setDraft(location), loading}}>
    {children}
    {draft && <Modal title="Shopping location" onClose={() => setDraft(undefined)}>
      <div className="location-editor">
        {locationError && <div><Alert>{locationError}</Alert>
          <button className="text-button" type="button" onClick={()=>window.dispatchEvent(new Event("cravo-location"))}>Retry saved location</button></div>}
        {!locationError && selected?.city===city && (draft.area!==selected.area || draft.pincode!==selected.pincode) &&
          <button className="text-button" type="button" onClick={()=>setDraft(selected)}>Use refreshed saved location · {[selected.area,selected.pincode].filter(Boolean).join(" ")}</button>}
        <DetectLocation onDetected={setDraft} automatic={!location.pincode} />
        {(draft.source === "openstreetmap" || draft.pincode_approximate) && <p role="status" className="location-found"><MapPin size={17} />
          {draft.pincode_approximate ? `Suggested pincode ${draft.pincode}. Confirm it or enter your delivery pincode.` :
            draft.pincode ? "Location found. Confirm your delivery pincode." : "Area found. Enter your delivery pincode for shopping."}
        </p>}
        {draft.point && draft.pincode && <button type="button" className="text-button" onClick={() => setDraft({...draft,source:"manual",point:null})}>
          Use the pincode without saving an approximate position
        </button>}
        {previous && <button className="text-button" onClick={() => setDraft(previous)}>
          Use previous location · {[previous.area,previous.city,previous.pincode].filter(Boolean).join(", ")}
        </button>}
        <AsyncForm action={async form => {
          const city = String(form.get("city")) as Profile["city"];
          const area = String(form.get("area")).trim();
          const pincode = String(form.get("pincode")).trim();
          const same = city === draft.city && area === draft.area && pincode === draft.pincode;
          const detected = same && draft.source === "openstreetmap";
          const saved = await api<ShoppingLocation>("food/location", "PUT", {
            city, area, pincode, state:detected ? draft.state : "", source:detected ? "openstreetmap" : "manual",
            point:detected ? draft.point : null,
            pincode_approximate: same && !!draft.pincode_approximate,
          });
          setSelected(saved); setLocationError("");setDraft(undefined);
          await onSaved();
        }}>
          {busy => <><label>City<select name="city" value={draft.city} onChange={event =>
            setDraft({city:event.target.value as Profile["city"], area:"", pincode:"", state:"", source:"manual", point:null})}>
            {cities.map(item => <option key={item}>{item}</option>)}</select></label>
          <PostalFields key={[draft.city,draft.area,draft.pincode].join("/")} draft={draft}
            onPick={match => setDraft({...draft,...match,source:"manual",point:null,pincode_approximate:false})} />
          <button className="button primary" disabled={busy}>{busy ? "Saving…" : "Save location"}</button></>}
        </AsyncForm>
        {location.updated_at && <small>Selected {new Date(location.updated_at).toLocaleDateString("en-IN")} · {location.source === "openstreetmap" ? "OpenStreetMap" : "Entered manually"}</small>}
      </div>
    </Modal>}
  </LocationContext>;
}

export function LocationButton({ toolbar = false }: {toolbar?: boolean}) {
  const {location, edit} = useShoppingLocation();
  const label = toolbar ? (location.area || location.city) : [location.area, location.city, location.pincode].filter(Boolean).join(" · ");
  return <button type="button" className={toolbar ? "location location-button" : "text-button"} onClick={edit} aria-label={"Change shopping location · " + label + (toolbar && location.pincode ? " " + location.pincode : "")}>
    <MapPin size={17} /><span>{label}</span>{toolbar && location.pincode && <small>{location.pincode}</small>}
  </button>;
}
