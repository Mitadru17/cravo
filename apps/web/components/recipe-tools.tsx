"use client";

import { OFFLINE } from "./offline";

import { ArrowLeft, ArrowRight, ArrowUpRight, Bookmark, Clock3, Volume2 } from "lucide-react";
import { useEffect, useState } from "react";
import Image from "next/image";
import styles from "./video-choice.module.css";
import { Alert } from "./common";
import { api } from "./data";
import { dadiCue, useDadiPreferences } from "./dadi-settings";
import {type Saved, type Watch} from "./phase3-data";

export function RecipeVideos({ id, name, openInitially = false }: { id:string;name:string;openInitially?:boolean }) {
  const [result, setResult] = useState<{key:string;videos:Watch[];status:string}>();
  const [selected, setSelected] = useState<string>();
  const [language, setLanguage] = useState("auto");
  const [opened, setOpened] = useState(openInitially);
  const searchKey = id + ":" + language;
  useEffect(() => {
    if (!opened || result?.key === searchKey) return;
    const stop = new AbortController();
    const timeout = window.setTimeout(()=>{stop.abort();setResult({key:searchKey,videos:[],status:"unavailable"});},30000);
    api<{videos:Watch[];status:string}>("food/videos/" + encodeURIComponent(id) + "?language=" + language, "GET", undefined, stop.signal)
      .then(value => {if(!stop.signal.aborted) setResult({key:searchKey, videos:value.videos.slice(0,4), status:value.status});})
      .catch(() => {if (!stop.signal.aborted) setResult({key:searchKey, videos:[], status:"unavailable"});})
      .finally(()=>window.clearTimeout(timeout));
    return () => {window.clearTimeout(timeout);stop.abort();};
  }, [opened, id, language, searchKey, result?.key]);

  const pending = opened && result?.key !== searchKey;
  const videos = result?.key === searchKey ? result.videos : [];
  const video = videos.find(item => item.id === selected) ?? videos[0];
  const languageNames:Record<string,string>={hi:"Hindi",kn:"Kannada",ta:"Tamil",te:"Telugu",mr:"Marathi",bn:"Bengali",en:"English"};
  const url = video ? "https://www.youtube.com/watch?v=" + video.id :
    "https://www.youtube.com/results?search_query=" + encodeURIComponent(name + " recipe " + (languageNames[language] ?? ""));
  return <details className="quote-detail" open={openInitially || undefined}
    onToggle={event => setOpened(event.currentTarget.open)}>
    <summary>Cooking videos</summary>
    <div className="video-player">
      {OFFLINE && <p className="muted" role="status">Offline tutorials: saved tutorial titles are available, but playback and new YouTube search require internet.</p>}
      {pending && <p role="status" className="muted">Finding related cooking tutorials…</p>}
      {video && <>
        {!OFFLINE && <iframe key={video.id} src={"https://www.youtube-nocookie.com/embed/" + video.id} loading="lazy"
          title={video.title} allow="encrypted-media; picture-in-picture" allowFullScreen referrerPolicy="strict-origin-when-cross-origin" />}
        <strong>{video.title}</strong>
        <p className="muted">{video.channel}{video.views != null && " · " +
          new Intl.NumberFormat("en-IN").format(video.views) + " views"}</p>
      </>}
      {!pending && result?.key === searchKey && result.status === "unavailable" && <Alert>
        {OFFLINE ? "No new video lookup while offline." : <>Live video search is temporarily unavailable. {video ? "A related tutorial is shown." : "You can still search on YouTube."}</>}
        {!OFFLINE && <>{" "}<button type="button" className="text-button" onClick={() => setResult(undefined)}>Try again</button></>}
      </Alert>}
      {!pending && !video && result?.key === searchKey && result.status !== "unavailable" &&
        <p className="muted">{OFFLINE ? "No saved tutorial found for this recipe." : "No verified tutorial found for this search. Use the YouTube search link below."}</p>}
      {video && <small className="muted">{video.origin}{!!video.creator_reply_threads &&
        " · Creator replied in "+video.creator_reply_threads+" of "+video.sampled_threads+" sampled threads"}</small>}
      {result?.status==="search" && videos.length<4 && <p className="muted">Only {videos.length} suitable tutorials could be verified.</p>}
      {videos.length > 1 && <div className={styles.choices} role="group" aria-label="More tutorials">
        {videos.map(item => <button className={styles.choice+(OFFLINE ? " "+styles.offlineChoice : "")} key={item.id} type="button" aria-pressed={item.id===video?.id}
          onClick={()=>setSelected(item.id)}>
          {!OFFLINE && <Image src={item.thumbnail ?? ("https://i.ytimg.com/vi/"+item.id+"/mqdefault.jpg")} alt="" width={104} height={58} />}
          <span><small>{item.origin}</small><strong>{item.title}</strong><small>{item.channel}
          {item.views!=null && " · "+new Intl.NumberFormat("en-IN",{notation:"compact"}).format(item.views)+" views"}</small>
          {!!item.creator_reply_threads && <small>Creator replied in {item.creator_reply_threads} of {item.sampled_threads} sampled threads</small>}</span>
        </button>)}
      </div>}
      {!pending && <div className="video-actions">
        {OFFLINE ? <button className="button secondary" disabled type="button">YouTube needs internet</button> :
          <a href={url} target="_blank" rel="noreferrer" className="button secondary">{video ? "Watch on YouTube" : "Find this recipe on YouTube"} <ArrowUpRight size={15} /></a>}
        <label>Tutorial language<select disabled={OFFLINE} value={language} onChange={event => setLanguage(event.target.value)}>
          <option value="auto">Regional + English</option><option value="en">English only</option>
          {Object.entries(languageNames).filter(([key])=>key!=="en").map(([key,label])=>
            <option value={key} key={key}>{label} + English</option>)}
        </select></label>
      </div>}
    </div>
  </details>;
}

export function SaveRecipe({ recipe, initial, onSaved }: { recipe:string;initial?:boolean;onSaved?:()=>void }) {
  const [saved,setSaved]=useState(initial ?? false);
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(false);
  useEffect(()=>{
    if (initial !== undefined) return;
    const abort=new AbortController();
    api<Saved[]>("food/saved","GET",undefined,abort.signal).then(rows=>setSaved(rows.some(row=>row.key===recipe)))
      .catch(failure=>{if(!abort.signal.aborted)setError(failure.message);});
    return ()=>abort.abort();
  },[recipe, initial]);
  return <><button className="button secondary" type="button" aria-pressed={saved} disabled={busy} onClick={async()=>{
    setBusy(true);
    try {await api("food/saved/"+recipe,saved?"DELETE":"PUT");setSaved(!saved);setError("");onSaved?.();}
    catch(error){setError(error instanceof Error?error.message:"Could not update the saved recipe.");}
    finally{setBusy(false);}
  }}><Bookmark size={17} />{saved?"Saved recipe":"Save recipe"}</button>{error && <Alert>{error}</Alert>}</>;
}

export function CookingSteps({ steps, storageKey, onDone }: { steps: string[];storageKey:string;onDone:()=>void }) {
  const key = "cravo-cooking:" + storageKey;
  const prefs = useDadiPreferences();
  const [step,setStep]=useState(() => {
    try {
      const saved = Number(sessionStorage.getItem(key));
      return Number.isInteger(saved) && saved >= 0 && saved < steps.length ? saved : 0;
    } catch { return 0; }
  });
  function move(next: number) {
    try { sessionStorage.setItem(key, String(next)); } catch {}
    setStep(next);
    dadiCue(steps[next], "cooking_guide");
  }
  function finish() {
    try { sessionStorage.removeItem(key); } catch {}
    onDone();
  }
  const [minutes,setMinutes]=useState(5);
  const [timer,setTimer]=useState<{until:number;left:number} | null>(null);
  useEffect(()=>{
    if (!timer?.until) return;
    const interval=window.setInterval(()=>{
      const left=Math.max(0,Math.ceil((timer.until-Date.now())/1000));
      setTimer({until:left?timer.until:0,left});
    },250);
    return ()=>window.clearInterval(interval);
  },[timer?.until]);
  return <section className="cook-mode">
    <div className="section-heading"><h3>Cooking mode</h3><span>Step {step+1} of {steps.length}</span></div>
    <progress aria-label="Cooking progress" value={step+1} max={steps.length} />
    <p className="cook-instruction" aria-live="polite">{steps[step]}</p>
    {prefs.readAloud && <button type="button" className="text-button" onClick={() => dadiCue(steps[step], "cooking_guide", true, true)}><Volume2 size={17} /> Read this step</button>}
    <div className="form-actions">
      <button className="button secondary" disabled={step===0} onClick={()=>move(step-1)}><ArrowLeft size={17} />Previous</button>
      <button className="button primary" onClick={()=>step===steps.length-1?finish():move(step+1)}>
        {step===steps.length-1?"Finish cooking":"Next step"}<ArrowRight size={17} /></button></div>
    <div className="cook-timer"><Clock3 size={18} /><label>Timer length <input type="number" min={1} max={120} value={minutes} onChange={event=>setMinutes(Number(event.target.value))} /> min</label>
      {timer?.until ? <button className="button secondary" onClick={()=>setTimer(null)}>Cancel timer</button> :
        <button className="button secondary" disabled={minutes<1 || minutes>120} onClick={()=>setTimer({until:Date.now()+minutes*60_000,left:minutes*60})}>Start timer</button>}
      {timer && <output aria-live={timer.left===0?"polite":"off"}>{timer.left
        ? Math.floor(timer.left/60)+":"+String(timer.left%60).padStart(2,"0") : "Timer finished"}</output>}
    </div>
  </section>;
}
