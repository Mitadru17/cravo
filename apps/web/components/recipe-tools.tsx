"use client";

import { ArrowLeft, ArrowRight, ArrowUpRight, Bookmark, CirclePlay, Clock3, Search, Volume2 } from "lucide-react";
import Image from "next/image";
import { useEffect, useState } from "react";
import { Alert, AsyncForm } from "./common";
import { api } from "./data";
import { speechLocale, useDadiPreferences } from "./dadi-settings";
import {type Saved, type Watch} from "./phase3-data";

export function VideoPlayer({ videos, dish, status }: { videos:Watch[];dish:string;status?:string }) {
  const [selected,setSelected]=useState<Watch | null>(null);
  const search="https://www.youtube.com/results?search_query=" + encodeURIComponent(dish+" recipe");
  return <div className="video-player">
    {selected && <iframe key={selected.id} src={"https://www.youtube-nocookie.com/embed/"+selected.id+"?autoplay=1"}
      title={selected.title} allow="autoplay; encrypted-media; picture-in-picture" allowFullScreen referrerPolicy="strict-origin-when-cross-origin" />}
    {videos.length ? <ul className="work-rows">{videos.map(video=><li key={video.id}>
      <button className="text-button" onClick={()=>setSelected(video)}>
        {video.thumbnail ? <Image src={video.thumbnail} width={80} height={45} alt="" /> : <CirclePlay size={18} />}{video.title}</button>
      <small>{video.channel}{video.duration && " · " + video.duration.replace(/^PT/, "").toLowerCase()}</small><a className="icon-button" href={"https://www.youtube.com/watch?v="+video.id}
        target="_blank" rel="noreferrer" aria-label={"Open " + video.title + " on YouTube"}><ArrowUpRight size={17} /></a></li>)}</ul> :
      <p className="muted">{status === "unconfigured" ? "Live video search needs a YouTube API key." :
        status === "unavailable" ? "Video search is temporarily unavailable." : "No suitable tutorial was returned."}</p>}
    <a href={search} target="_blank" rel="noreferrer" className="text-button">Search YouTube <ArrowUpRight size={15} /></a>
  </div>;
}

export function RecipeVideos({ id, name, openInitially = false }: { id:string;name:string;openInitially?:boolean }) {
  const [result,setResult]=useState<{videos:Watch[];status:string}>();
  const [language,setLanguage]=useState("en");
  const [state,setState]=useState("");
  return <details className="quote-detail" open={openInitially || undefined}>
    <summary>Cooking videos</summary>
    <AsyncForm action={async () => {
      const result=await api<{videos:Watch[];status:string}>("food/videos/"+id+"?language="+language);
      setResult(result);setState(language);
    }}>{busy => <div className="form-actions">
      <label>Language<select value={language} onChange={event=>setLanguage(event.target.value)}>
        <option value="en">English</option><option value="hi">Hindi</option></select></label>
      <button className="button secondary" disabled={busy}><Search size={16} />{busy?"Looking…":"Find tutorials"}</button>
    </div>}</AsyncForm>
    {result && <VideoPlayer key={state} videos={result.videos} status={result.status} dish={name} />}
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
    {prefs.voice && <button type="button" className="text-button" onClick={() => {
      if (!("speechSynthesis" in window)) return;
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(steps[step]); utterance.lang = speechLocale(prefs.language);
      window.speechSynthesis.speak(utterance);
    }}><Volume2 size={17} /> Read this step</button>}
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
