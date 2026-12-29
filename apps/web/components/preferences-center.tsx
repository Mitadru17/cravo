"use client";

import { Bell, LocateFixed, Mic, ShieldCheck, Sparkles, Flame, Leaf, CookingPot, ChefHat, Soup, Sunrise, Sun, Moon, ShoppingBasket, Store, Truck, Heart, Plus, X, Volume2, MessageCircle } from "lucide-react";
import { useEffect, useState } from "react";
import Image from "next/image";
import { Alert, AsyncForm } from "./common";
import { api } from "./data";
import { type DadiPreferences, setDadiPreferences, useDadiPreferences } from "./dadi-settings";
import { LocationButton } from "./shopping-location";
import dynamic from "next/dynamic";
import { VisualChoice } from "./visual-choice";
const ProductSearch = dynamic(()=>import("./food-picker").then(module=>module.ProductSearch),{loading:()=> <p role="status" className="muted">Loading ingredient search…</p>});

type Taste = {
  favorites: string[]; dislikes: string[]; cuisines: string[]; names: Record<string, string>;
  spice: string; experience: string; meal_slot: string; shopping: string;
};
export function TastePanel() {
  const [value, setValue] = useState<Taste>();
  const [cuisineDraft, setCuisineDraft] = useState("");
  const [error, setError] = useState("");
  const [attempt,setAttempt] = useState(0);
  const [message, setMessage] = useState("");
  const [picking, setPicking] = useState<"favorites" | "dislikes">();
  useEffect(() => {
    const stop = new AbortController();
    const timer=window.setTimeout(()=>{setError("Food preferences are taking longer than expected. Try again.");stop.abort();},15_000);
    api<Taste>("food/preferences", "GET", undefined, stop.signal).then(row => {
      if(!stop.signal.aborted){setValue(row);setCuisineDraft(row.cuisines.join(", "));setError("");}
    }).catch(failure => {if (!stop.signal.aborted) setError(failure.message);}).finally(()=>window.clearTimeout(timer));
    return () => {window.clearTimeout(timer);stop.abort();};
  }, [attempt]);
  return <section className="surface">
    <h2>Food preferences</h2>
    {error && <><Alert>{error}</Alert><button type="button" className="button secondary" onClick={()=>{setError("");setAttempt(value=>value+1);}}>Retry food preferences</button></>}
    {!value && !error && <p role="status" className="muted">Loading food preferences…</p>}
    {value && <AsyncForm action={async form => {
      const saved = await api<Taste>("food/preferences", "PUT", {
        favorites: value.favorites, dislikes: value.dislikes, cuisines: String(form.get("cuisines")).split(",").map(v => v.trim()).filter(Boolean),
        spice: form.get("spice"), experience: form.get("experience"), meal_slot: form.get("slot"), shopping: form.get("shopping"),
      });
      setValue(saved);setCuisineDraft(saved.cuisines.join(", "));setMessage("Food preferences saved.");
    }}>{busy => <>
      <fieldset className="visual-choice"><legend>Favorite cuisines</legend>
        <div className="visual-options visual-options-photo cuisine-options">{[
          ["Bengali","/food/machher-jhol.webp"],["Punjabi","/food/palak-paneer.webp"],
          ["Karnataka","/food/bisi-bele-bath.webp"],["Gujarati","/food/khaman-dhokla.webp"],
          ["Kerala","/food/appam.webp"],["Hyderabadi","/food/hyderabadi-biryani.webp"],
        ].map(([name, image]) => {
          const selected = cuisineDraft.split(",").map(item => item.trim()).filter(Boolean);
          const active = selected.some(item => item.toLowerCase() === name.toLowerCase());
          return <button key={name} type="button" className="cuisine-option" aria-pressed={active}
            onClick={() => setCuisineDraft((active ? selected.filter(item => item.toLowerCase() !== name.toLowerCase()) : [...selected, name]).join(", ").slice(0,250))}>
            <span className="visual-option-photo"><Image src={image} alt="" fill sizes="140px" unoptimized /></span><span>{name}</span>
          </button>;
        })}</div>
        <label>Selected cuisines or add your own<input name="cuisines" value={cuisineDraft} onChange={event => setCuisineDraft(event.target.value)} placeholder="Bengali, Punjabi, Karnataka" maxLength={250} /></label>
      </fieldset>
      <VisualChoice legend="Spice preference" name="spice" selected={value.spice} options={[
        {value:"mild",label:"Mild",icon:Leaf},{value:"medium",label:"Medium",icon:Flame},{value:"hot",label:"Hot",icon:Flame},
      ]} />
      <VisualChoice legend="Cooking experience" name="experience" selected={value.experience} options={[
        {value:"learning",label:"Learning",icon:Soup},{value:"regular",label:"Regular cook",icon:CookingPot},{value:"confident",label:"Confident cook",icon:ChefHat},
      ]} />
      <VisualChoice legend="Meal I usually plan" name="slot" selected={value.meal_slot} options={[
        {value:"breakfast",label:"Breakfast",icon:Sunrise},{value:"lunch",label:"Lunch",icon:Sun},{value:"dinner",label:"Dinner",icon:Moon},
      ]} />
      <VisualChoice legend="Shopping preference" name="shopping" selected={value.shopping} options={[
        {value:"any",label:"Any shop",icon:ShoppingBasket},{value:"local",label:"Local shops",icon:Store},{value:"online",label:"Online groceries",icon:Truck},
      ]} />
      {(["favorites", "dislikes"] as const).map(field => <div key={field} className="preference-foods">
        <div className="section-heading"><h3>{field === "favorites" ? <Heart size={17} /> : <X size={17} />}{field === "favorites" ? "Favorite ingredients" : "Ingredients I dislike"}</h3>
          <button type="button" className="text-button" onClick={() => setPicking(picking === field ? undefined : field)}>{picking === field ? <X size={16} /> : <Plus size={16} />}{picking === field ? "Close search" : "Add ingredient"}</button></div>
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

export function PermissionCenter() {
  const prefs = useDadiPreferences();
  const [permission, setPermission] = useState({ geolocation: "Unknown", microphone: "Unknown", notifications: "Unknown" });
  const [message, setMessage] = useState("");
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);

  useEffect(() => {
    const engine = window.speechSynthesis;
    if (!engine) return;
    const refresh = () => setVoices(engine.getVoices());
    refresh(); engine.addEventListener("voiceschanged", refresh);
    return () => engine.removeEventListener("voiceschanged", refresh);
  }, []);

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
    <p className="muted">Manage browser permissions from your site settings.</p>
    <ul className="work-rows">
      <li><LocateFixed size={18} /><span><strong>Location</strong><small>{permission.geolocation} · shopping location</small></span>
        <LocationButton /></li>
      <li><Mic size={18} /><span><strong>Microphone</strong><small>{permission.microphone} · optional voice input</small></span></li>
      <li><Bell size={18} /><span><strong>Notifications</strong><small>{permission.notifications} · reminders</small></span>
        <button className="text-button" type="button" onClick={() => void notify()}>Enable browser alerts</button></li>
    </ul>
    {message && <p role="status">{message}</p>}
    <details className="visual-privacy-note"><summary>Data and privacy</summary><p className="muted">Cravo uses an essential sign-in cookie. Receipt files stay in the browser. Grocery photo recognition is optional.</p></details>
    <h3><Sparkles size={17} /> Dadi on this device</h3>
    <div className="fields">
      <label>Appearance<select value={prefs.mode} onChange={event => set("mode", event.target.value as DadiPreferences["mode"])}>
        <option value="auto">3D when available</option><option value="2d">2D only</option><option value="hidden">Hide character image</option>
      </select></label>
      <label>Voice language<select value={prefs.language} onChange={event => set("language", event.target.value as DadiPreferences["language"])}>
        <option value="en-IN">English (India)</option><option value="hi-IN">Hindi</option><option value="hinglish">Hinglish</option>
      </select></label>
    </div>
    {!!voices.length && <label>Speech voice<select value={prefs.voiceURI} onChange={event => set("voiceURI", event.target.value)}>
      <option value="">Automatic for the selected language</option>{voices.map(voice =>
        <option key={voice.voiceURI} value={voice.voiceURI}>{voice.name} · {voice.lang}{voice.localService ? " · Installed" : ""}</option>)}
    </select></label>}
    {!voices.length && <p className="muted">Voice availability depends on the browser and device.</p>}
    <label className="toggle-row"><Mic size={18} /><input type="checkbox" checked={prefs.voice} onChange={event => set("voice", event.target.checked)} /> Microphone control</label>
    <label className="toggle-row"><Volume2 size={18} /><input type="checkbox" checked={prefs.readAloud} onChange={event => set("readAloud", event.target.checked)} /> Enable read-aloud buttons</label>
    <label className="toggle-row"><MessageCircle size={18} /><input type="checkbox" checked={prefs.guidance} onChange={event => set("guidance", event.target.checked)} /> Contextual captions</label>
  </section>;
}
