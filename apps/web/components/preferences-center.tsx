"use client";

import { Bell, LocateFixed, Mic, ShieldCheck, Sparkles } from "lucide-react";
import { useEffect, useState } from "react";
import { Alert, AsyncForm } from "./common";
import { api, type Profile } from "./data";
import { type DadiPreferences, setDadiPreferences, useDadiPreferences } from "./dadi-settings";
import { ProductSearch } from "./food-picker";

type Taste = {
  favorites: string[]; dislikes: string[]; cuisines: string[]; names: Record<string, string>;
  spice: string; experience: string; meal_slot: string; shopping: string;
};
const regions: { city: Profile["city"]; lat: number; lon: number }[] = [
  { city: "Bengaluru", lat: 12.97, lon: 77.59 }, { city: "Chennai", lat: 13.08, lon: 80.27 },
  { city: "Delhi", lat: 28.61, lon: 77.21 }, { city: "Hyderabad", lat: 17.39, lon: 78.49 },
  { city: "Mumbai", lat: 19.08, lon: 72.88 }, { city: "Pune", lat: 18.52, lon: 73.86 },
];

export function TastePanel() {
  const [value, setValue] = useState<Taste>();
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [picking, setPicking] = useState<"favorites" | "dislikes">();
  useEffect(() => {
    const stop = new AbortController();
    api<Taste>("food/preferences", "GET", undefined, stop.signal).then(setValue)
      .catch(failure => {if (!stop.signal.aborted) setError(failure.message);});
    return () => stop.abort();
  }, []);
  return <section className="surface">
    <h2>Food preferences</h2>
    {error && <Alert>{error}</Alert>}
    {value && <AsyncForm action={async form => {
      const saved = await api<Taste>("food/preferences", "PUT", {
        favorites: value.favorites, dislikes: value.dislikes, cuisines: String(form.get("cuisines")).split(",").map(v => v.trim()).filter(Boolean),
        spice: form.get("spice"), experience: form.get("experience"), meal_slot: form.get("slot"), shopping: form.get("shopping"),
      });
      setValue(saved);setMessage("Food preferences saved.");
    }}>{busy => <>
      <div className="fields"><label>Favorite cuisines<input name="cuisines" defaultValue={value.cuisines.join(", ")} placeholder="Bengali, Punjabi, Karnataka" maxLength={250} /></label>
        <label>Spice preference<select name="spice" defaultValue={value.spice}><option value="mild">Mild</option><option value="medium">Medium</option><option value="hot">Hot</option></select></label>
        <label>Cooking experience<select name="experience" defaultValue={value.experience}><option value="learning">Learning</option><option value="regular">I cook regularly</option><option value="confident">Confident cook</option></select></label>
        <label>Meal I usually plan<select name="slot" defaultValue={value.meal_slot}><option value="breakfast">Breakfast</option><option value="lunch">Lunch</option><option value="dinner">Dinner</option></select></label>
        <label>Shopping preference<select name="shopping" defaultValue={value.shopping}><option value="any">Any shop</option><option value="local">Local shops</option><option value="online">Online groceries</option></select></label></div>
      {(["favorites", "dislikes"] as const).map(field => <div key={field} className="preference-foods">
        <div className="section-heading"><h3>{field === "favorites" ? "Favorite ingredients" : "Ingredients I dislike"}</h3>
          <button type="button" className="text-button" onClick={() => setPicking(picking === field ? undefined : field)}>{picking === field ? "Close search" : "Add ingredient"}</button></div>
        <div className="chips">{value[field].map(id => <button key={id} className="chip" type="button" aria-label={"Remove " + (value.names[id] ?? id)}
          onClick={() => setValue({ ...value, [field]: value[field].filter(key => key !== id) })}>{value.names[id] ?? id}</button>)}</div>
        {picking === field && <ProductSearch allowProducts={false} onPick={item => {
          const other = field === "favorites" ? "dislikes" : "favorites";
          if (value[field].length < 16) setValue({ ...value, [field]: [...new Set([...value[field], item.id])],
            [other]: value[other].filter(key => key !== item.id), names: { ...value.names, [item.id]: item.name } });
          setPicking(undefined);
        }} />}
      </div>)}
      <button className="button primary" disabled={busy}>Save food preferences</button>
      {message && <p role="status">{message}</p>}
    </>}</AsyncForm>}
  </section>;
}

export function PermissionCenter({ profile, onCity }: { profile: Profile; onCity: (profile: Profile) => void }) {
  const prefs = useDadiPreferences();
  const [permission, setPermission] = useState({ geolocation: "Unknown", microphone: "Unknown", notifications: "Unknown" });
  const [suggestion, setSuggestion] = useState<Profile["city"]>();
  const [message, setMessage] = useState("");
  const [locating, setLocating] = useState(false);

  useEffect(() => {
    const remove: (() => void)[] = [];
    let live = true;
    for (const name of ["geolocation", "microphone", "notifications"] as const) {
      const supported = name === "geolocation" ? !!navigator.geolocation : name === "microphone" ? !!navigator.mediaDevices?.getUserMedia : "Notification" in window;
      if (!supported) {
        Promise.resolve().then(() => { if (live) setPermission(current => ({ ...current, [name]: "Unavailable" })); });
        continue;
      }
      if (!navigator.permissions) continue;
      navigator.permissions.query({ name }).then(status => {
        if (!live) return;
        const update = () => setPermission(current => ({ ...current, [name]: status.state }));
        update(); status.addEventListener("change", update);
        remove.push(() => status.removeEventListener("change", update));
      }).catch(() => {});
    }
    return () => { live = false; remove.forEach(stop => stop()); };
  }, []);

  function locate() {
    if (!navigator.geolocation) { setMessage("Location is unavailable. Use your city or enter a pincode."); return; }
    setLocating(true);setSuggestion(undefined);
    navigator.geolocation.getCurrentPosition(({coords}) => {
      const nearest = regions.map(({ city, lat, lon }) => ({ city, distance: Math.hypot(
        (lat - coords.latitude) * 111, (lon - coords.longitude) * 105) })).sort((a, b) => a.distance - b.distance)[0];
      setLocating(false);
      if (nearest.distance <= 42) {
        setSuggestion(nearest.city);setPermission(current => ({ ...current, geolocation: "granted" }));
        setMessage("Your approximate city is " + nearest.city + ". Use it or keep your current choice.");
      } else setMessage("Your location is outside Cravo’s supported city areas. Enter a pincode or choose a city.");
    }, error => {
      setLocating(false);
      if (error.code === 1) setPermission(current => ({ ...current, geolocation: "denied" }));
      setMessage("Location was unavailable. You can keep using your selected city and pincode.");
    }, { enableHighAccuracy: false, timeout: 8000, maximumAge: 120000 });
  }
  async function notify() {
    if (!("Notification" in window)) { setMessage("Browser alerts are unavailable here."); return; }
    try {
      const next = await Notification.requestPermission();
      setPermission(current => ({ ...current, notifications: next }));
      setMessage(next === "granted" ? "Alerts are available while Cravo is open." : "In-app reminders remain available.");
    } catch { setMessage("Use your browser’s site permissions to change alerts."); }
  }
  function set<Key extends keyof DadiPreferences>(name: Key, value: DadiPreferences[Key]) {
    setDadiPreferences({ ...prefs, [name]: value });
  }
  return <section className="surface permission-center">
    <h2><ShieldCheck size={20} /> Permissions and privacy</h2>
    <p className="muted">Your browser controls access. Change a permission later from the site settings beside its address.</p>
    <ul className="work-rows">
      <li><LocateFixed size={18} /><span><strong>Location</strong><small>{permission.geolocation} · approximate city for food and grocery results</small></span>
        <button className="text-button" type="button" onClick={locate} disabled={locating}>{locating ? "Checking…" : "Use current location"}</button></li>
      <li><Mic size={18} /><span><strong>Microphone</strong><small>{permission.microphone} · requested when you choose voice</small></span></li>
      <li><Bell size={18} /><span><strong>Notifications</strong><small>{permission.notifications} · meal and pantry reminders</small></span>
        <button className="text-button" type="button" onClick={() => void notify()}>Enable browser alerts</button></li>
    </ul>
    {message && <p role="status">{message}</p>}
    {suggestion && <AsyncForm action={async () => {
      const saved = await api<Profile>("profile", "PUT", { ...profile, city: suggestion });
      onCity(saved);setSuggestion(undefined);setMessage("City updated. Use a pincode for more precise grocery lookups.");
    }}>{busy => <button className="button primary" disabled={busy}>Use {suggestion}</button>}</AsyncForm>}
    <p className="muted">Cravo uses an essential sign-in cookie. Receipt files stay in the browser. Grocery photo recognition is optional.</p>
    <h3><Sparkles size={17} /> Dadi on this device</h3>
    <div className="fields">
      <label>Appearance<select value={prefs.mode} onChange={event => set("mode", event.target.value as DadiPreferences["mode"])}>
        <option value="auto">3D when available</option><option value="2d">2D only</option><option value="hidden">Hide character image</option>
      </select></label>
      <label>Voice language<select value={prefs.language} onChange={event => set("language", event.target.value as DadiPreferences["language"])}>
        <option value="en-IN">English (India)</option><option value="hi-IN">Hindi</option><option value="hinglish">Hinglish</option>
      </select></label>
    </div>
    <label className="toggle-row"><input type="checkbox" checked={prefs.voice} onChange={event => set("voice", event.target.checked)} /> Voice controls</label>
    <label className="toggle-row"><input type="checkbox" checked={prefs.readAloud} onChange={event => set("readAloud", event.target.checked)} /> Read Dadi’s replies aloud</label>
    <label className="toggle-row"><input type="checkbox" checked={prefs.guidance} onChange={event => set("guidance", event.target.checked)} /> Show Dadi’s suggested questions</label>
  </section>;
}
