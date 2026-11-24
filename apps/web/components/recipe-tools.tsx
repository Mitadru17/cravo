"use client";

import { ArrowLeft, ArrowRight, ArrowUpRight, Bookmark, CirclePlay, Clock3, Search } from "lucide-react";
import Image from "next/image";
import { useEffect, useState } from "react";
import { Alert, AsyncForm, Blank, Modal } from "./common";
import { api } from "./data";
import {type ExternalRecipe, type Saved, type Watch} from "./phase3-data";

export function VideoPlayer({ videos, dish, status }: { videos:Watch[];dish:string;status?:string }) {
  const [selected,setSelected]=useState<Watch | null>(null);
  const search="https://www.youtube.com/results?search_query=" + encodeURIComponent(dish+" recipe");
  return <div className="video-player">
    {selected && <iframe key={selected.id} src={"https://www.youtube-nocookie.com/embed/"+selected.id+"?autoplay=1"}
      title={selected.title} allow="autoplay; encrypted-media; picture-in-picture" allowFullScreen referrerPolicy="strict-origin-when-cross-origin" />}
    {videos.length ? <ul className="work-rows">{videos.map(video=><li key={video.id}>
      <button className="text-button" onClick={()=>setSelected(video)}><CirclePlay size={18} /> {video.title}</button>
      <small>{video.channel}</small><a className="icon-button" href={"https://www.youtube.com/watch?v="+video.id}
        target="_blank" rel="noreferrer" aria-label={"Open " + video.title + " on YouTube"}><ArrowUpRight size={17} /></a></li>)}</ul> :
      <p className="muted">{status === "unconfigured" ? "Live video search needs a YouTube API key." :
        status === "unavailable" ? "Video search is temporarily unavailable." : "No suitable tutorial was returned."}</p>}
    <a href={search} target="_blank" rel="noreferrer" className="text-button">Search YouTube <ArrowUpRight size={15} /></a>
  </div>;
}

export function RecipeVideos({ id,name }: { id:string;name:string }) {
  const [result,setResult]=useState<{videos:Watch[];status:string}>();
  const [language,setLanguage]=useState("en");
  const [state,setState]=useState("");
  return <details className="quote-detail">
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

export function SaveRecipe({ recipe, onSaved }: { recipe:string;onSaved?:()=>void }) {
  const [saved,setSaved]=useState(false);
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(false);
  useEffect(()=>{
    const abort=new AbortController();
    api<Saved[]>("food/saved","GET",undefined,abort.signal).then(rows=>setSaved(rows.some(row=>row.key===recipe)))
      .catch(failure=>{if(!abort.signal.aborted)setError(failure.message);});
    return ()=>abort.abort();
  },[recipe]);
  return <><button className="button secondary" type="button" aria-pressed={saved} disabled={busy} onClick={async()=>{
    setBusy(true);
    try {await api("food/saved/"+recipe,saved?"DELETE":"PUT");setSaved(!saved);setError("");onSaved?.();}
    catch(error){setError(error instanceof Error?error.message:"Could not update the saved recipe.");}
    finally{setBusy(false);}
  }}><Bookmark size={17} />{saved?"Saved recipe":"Save recipe"}</button>{error && <Alert>{error}</Alert>}</>;
}

export function CookingSteps({ steps, onDone }: { steps: string[];onDone:()=>void }) {
  const [step,setStep]=useState(0);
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
    <div className="form-actions">
      <button className="button secondary" disabled={step===0} onClick={()=>setStep(step-1)}><ArrowLeft size={17} />Previous</button>
      <button className="button primary" onClick={()=>step===steps.length-1?onDone():setStep(step+1)}>
        {step===steps.length-1?"Finish cooking":"Next step"}<ArrowRight size={17} /></button></div>
    <div className="cook-timer"><Clock3 size={18} /><label>Timer length <input type="number" min={1} max={120} value={minutes} onChange={event=>setMinutes(Number(event.target.value))} /> min</label>
      {timer?.until ? <button className="button secondary" onClick={()=>setTimer(null)}>Cancel timer</button> :
        <button className="button secondary" disabled={minutes<1 || minutes>120} onClick={()=>setTimer({until:Date.now()+minutes*60_000,left:minutes*60})}>Start timer</button>}
      {timer && <output aria-live={timer.left===0?"polite":"off"}>{timer.left
        ? Math.floor(timer.left/60)+":"+String(timer.left%60).padStart(2,"0") : "Timer finished"}</output>}
    </div>
  </section>;
}

export function ExternalDiscovery({ initial }: { initial?:string }) {
  const [results,setResults]=useState<ExternalRecipe[]>();
  const [selected,setSelected]=useState<ExternalRecipe | null>(null);
  const [detailError,setDetailError]=useState("");
  const [opening,setOpening]=useState("");
  async function open(id:string) {
    setOpening(id);setDetailError("");
    try {setSelected(await api<ExternalRecipe>("food/discover/"+id));}
    catch(error){setDetailError(error instanceof Error?error.message:"Could not open the external recipe.");}
    finally{setOpening("");}
  }
  return <>
    <AsyncForm action={async form => {
      const params=new URLSearchParams({q:String(form.get("query")).trim(),kind:String(form.get("kind"))});
      setResults(await api<ExternalRecipe[]>("food/discover?"+params));
    }}>{busy=><>
      <div className="fields"><label>Search TheMealDB<input type="search" name="query" defaultValue={initial} placeholder="Dal fry, Indian, chickpeas…" required maxLength={80} /></label>
        <label>Search by<select name="kind"><option value="name">Dish name</option><option value="ingredient">Ingredient</option>
          <option value="cuisine">Cuisine</option></select></label></div>
      <button className="button primary" disabled={busy}><Search size={17} />{busy?"Searching…":"Search external recipes"}</button></>}</AsyncForm>
    {detailError && <Alert>{detailError}</Alert>}
    {results && (results.length ? <ul className="work-rows external-results">{results.map(row=><li key={row.id}>
      {row.image && <Image src={row.image} alt="" width={54} height={48} />}
      <span><strong>{row.name}</strong><small>{row.cuisine || "External recipe"} · {row.source}</small></span>
      <button className="text-button" disabled={opening===row.id} onClick={()=>void open(row.id)}>{opening===row.id?"Opening…":"View recipe"} <ArrowRight size={16} /></button>
    </li>)}</ul> : <Blank title="No external recipes found">Try the dish name or a single ingredient.</Blank>)}
    {selected && <Modal title={selected.name} onClose={()=>setSelected(null)} wide>
      {selected.image && <Image className="external-image" src={selected.image} alt="" width={640} height={350} sizes="(max-width: 700px) 90vw, 640px" />}
      <p className="muted">Recipe and image by <a className="text-button" href={selected.url} target="_blank" rel="noreferrer">{selected.source} <ArrowUpRight size={13} /></a>.
        Ingredient, dietary, equipment and price information needs your review before cooking.</p>
      <SaveRecipe recipe={"mealdb--"+selected.id} />
      <h3>Ingredients</h3>
      <ul className="ingredient-list">{selected.ingredients.map((row,index)=><li key={index}><span>{row.name}</span><strong>{row.measure}</strong></li>)}</ul>
      <h3>Method</h3><p className="external-instructions">{selected.instructions || "Open TheMealDB for the full method."}</p>
      <h3>Video</h3><VideoPlayer dish={selected.name} videos={selected.video ? [{
        id:selected.video,title:"Recipe video linked by TheMealDB",channel:"TheMealDB",origin:"Source tutorial"
      }] : []} />
    </Modal>}
  </>;
}

export function SavedRecipes({ onCatalog }: {onCatalog:(id:string)=>Promise<void>}) {
  const [items,setItems]=useState<Saved[]>();
  const [error,setError]=useState("");
  const [external,setExternal]=useState<ExternalRecipe | null>(null);
  useEffect(()=>{
    const abort=new AbortController();
    api<Saved[]>("food/saved","GET",undefined,abort.signal).then(setItems).catch(error=>{if(!abort.signal.aborted)setError(error.message);});
    return()=>abort.abort();
  },[]);
  return <>{error && <Alert>{error}</Alert>}
    {!items ? <p role="status">Loading saved recipes…</p> : !items.length ? <Blank title="No saved recipes yet" /> :
      <ul className="work-rows">{items.map(row=><li key={row.key}><strong>{row.name}</strong>
        <button className="text-button" onClick={async()=>{
          try {if(row.key.startsWith("mealdb--")) setExternal(await api<ExternalRecipe>("food/discover/"+row.key.slice(8)));
            else await onCatalog(row.key);
          }catch(error){setError(error instanceof Error?error.message:"Could not open recipe.");}
        }}>Open <ArrowRight size={16} /></button>
        <AsyncForm action={async()=>{await api("food/saved/"+row.key,"DELETE");setItems(current=>current?.filter(item=>item.key!==row.key));}}>
          {busy=><button className="text-button danger" disabled={busy}>Remove</button>}</AsyncForm>
      </li>)}</ul>}
    {external && <Modal title={external.name} onClose={()=>setExternal(null)}>
      <p className="external-instructions">{external.instructions}</p><a className="text-button" href={external.url} target="_blank" rel="noreferrer">View at TheMealDB <ArrowUpRight size={15} /></a>
    </Modal>}
  </>;
}
