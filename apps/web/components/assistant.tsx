"use client";

import { ArrowRight, Mic, Minus, Send, Sparkles, Volume2, VolumeX, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { Alert, AsyncForm, MealList } from "./common";
import { api, type Meal, type Result } from "./data";
import { navPaths, type Action } from "./phase3-data";
import { useDictation } from "./voice";
import { DadiVisual, type DadiState } from "./dadi";
import { setDadiPreferences, speechLocale, useDadiPreferences } from "./dadi-settings";

type Exchange = {question: string;message:string;result:Result|null;actions:Action[]};
type Props = {onMeal:(meal:Meal)=>void;onExpense:(amount:number|null)=>void;close?:()=>void;activeRecipe?:string;
  prompt?:string;onState?:(state:DadiState)=>void};

export function Assistant({ onMeal,onExpense,close,activeRecipe,prompt,onState }: Props) {
  const [question,setQuestion]=useState(prompt ?? "");
  const [exchanges,setExchanges]=useState<Exchange[]>([]);
  const [error,setError]=useState("");
  const preferences = useDadiPreferences();
  const [language,setLanguage]=useState(preferences.language);
  const [awaiting, setAwaiting] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [emotion, setEmotion] = useState<DadiState>("greeting");
  const { listening, message, setMessage, listen } = useDictation(setQuestion, speechLocale(language));
  const [ready,setReady]=useState(false);
  const thread=useRef<HTMLDivElement>(null);
  const input=useRef<HTMLInputElement>(null);
  const router=useRouter();
  const animation = listening ? "listening" : speaking ? "speaking" : awaiting ? "thinking" : emotion;
  useEffect(()=>{onState?.(animation);},[animation,onState]);
  useEffect(()=>{if (close) input.current?.focus();},[close]);
  useEffect(()=>{
    const abort=new AbortController();
    api<Exchange[]>("assistant/history","GET",undefined,abort.signal).then(setExchanges)
      .catch(error=>{if(!abort.signal.aborted)setError(error.message);})
      .finally(()=>{if(!abort.signal.aborted)setReady(true);});
    return ()=>{
      abort.abort();
      if("speechSynthesis" in window) window.speechSynthesis.cancel();
    };
  },[]);
  useEffect(()=>{if(thread.current) thread.current.scrollTop=thread.current.scrollHeight;},[exchanges]);

  function speak(text:string) {
    const browser = window;
    if (!("speechSynthesis" in browser)) {setMessage("Audio playback is unavailable in this browser.");return;}
    browser.speechSynthesis.cancel();
    const speech=new SpeechSynthesisUtterance(text);
    speech.lang=speechLocale(language);
    const voices=browser.speechSynthesis.getVoices();
    speech.voice=voices.find(voice=>voice.localService && voice.lang===speech.lang)
      ?? voices.find(voice=>voice.lang===speech.lang) ?? null;
    speech.onstart=()=>setSpeaking(true);
    speech.onend=speech.onerror=()=>setSpeaking(false);
    browser.speechSynthesis.speak(speech);
  }
  function run(action:Action) {
    if (action.type==="expense") {close?.();onExpense(action.amount);return;}
    if (!navPaths.has(action.path)) return;
    close?.();
    const search=new URLSearchParams(action.query).toString();
    router.push(action.path+(search?"?"+search:""));
  }
  return <section className={close ? "assistant assistant-compact" : "surface assistant"}>
    {error && <Alert>{error}</Alert>}
    {preferences.guidance && ready && !exchanges.length && <><h2>What are you in the mood for?</h2>
      <p>Tell me your budget, time, equipment or an ingredient you’d like to use.</p>
      <div className="chips">{["High-protein dinner under ₹80","What can I cook for free today?","Scan a receipt"].map(example=>
        <button className="chip" key={example} onClick={()=>setQuestion(example)}>{example}</button>)}</div></>}
    {exchanges.length>0 && <button className="text-button" onClick={async()=>{
      try{await api("assistant/history","DELETE");setExchanges([]);setError("");}catch(error){setError(error instanceof Error?error.message:"Could not clear history.");}
    }}>Clear conversation</button>}
    <div ref={thread} className="conversation" aria-live="polite">
      {exchanges.map((exchange,index)=><div key={index} className="exchange">
        <p className="request">{exchange.question}</p>
        <div className="reply"><Sparkles size={17} /><span>{exchange.message}</span></div>
        {exchange.result?.meals.length ? <MealList meals={exchange.result.meals} onMeal={meal=>{close?.();onMeal(meal);}} /> : null}
        <div className="form-actions">
          {(exchange.actions ?? []).map(action=><button key={action.label} className="text-button" onClick={()=>run(action)}>{action.label}<ArrowRight size={15} /></button>)}
          <button className="icon-button" aria-label="Read response aloud" onClick={()=>speak(exchange.message)}><Volume2 size={17} /></button>
        </div>
      </div>)}
    </div>
    <AsyncForm action={async () => {
      if(!question.trim()) return;
      setAwaiting(true);
      try {
        const reply=await api<Omit<Exchange,"question">>("assistant","POST",{message:question, recipe_id: activeRecipe});
        setEmotion(reply.actions.length ? "point_right" : "approve");
        setExchanges(current=>[...current,{question,...reply}].slice(-20));setQuestion("");setMessage("");
        if (preferences.readAloud) speak(reply.message);
      } catch (failure) { setEmotion("concern"); throw failure; }
      finally { setAwaiting(false); }
    }}>{busy=><>
      <div className="assistant-input"><label><span className="sr-only">Ask Dadi</span>
        <input ref={input} name="message" required maxLength={500} value={question} onChange={event=>setQuestion(event.target.value)}
          placeholder="I have ₹80 and 10 minutes…" /></label>
        <button className="button primary" disabled={busy || !question.trim()} aria-label="Send request"><Send size={18} />{busy?"Checking…":"Send"}</button></div>
      {preferences.voice && <div className="voice-tools"><button type="button" className="button secondary" disabled={busy} onClick={listen}><Mic size={16} />{listening?"Stop listening":"Use microphone"}</button>
        <label><span className="sr-only">Voice language</span><select value={language} onChange={event=>setLanguage(event.target.value as typeof language)}>
          <option value="en-IN">English (India)</option><option value="hi-IN">Hindi</option><option value="hinglish">Hinglish</option></select></label></div>}
      {message && <p className="muted" role="status">{message}</p>}
    </>}</AsyncForm>
  </section>;
}

const contextPrompts: Record<string,string> = {
  "/today":"What fits my budget today?", "/pantry":"What can I cook from my pantry?", "/pantry/import":"Help me scan a receipt",
  "/plan":"Open my meal plan", "/recipes":"Find a recipe I can cook", "/compare":"Help me compare ways to eat",
  "/history":"Open my food history", "/budget":"How much have I spent today?", "/settings":"Open my settings",
};

export function FloatingCompanion({view,blocked,cooked,...props}:Props & {view:string;blocked:boolean;cooked:number}) {
  const [open,setOpen]=useState(false);
  const [prompt,setPrompt]=useState("");
  const [minimized,setMinimized]=useState(false);
  const [animation,setAnimation]=useState<DadiState>("idle");
  const [awake,setAwake]=useState(false);
  const [bubbleDismissed,setBubbleDismissed]=useState(false);
  const preferences = useDadiPreferences();
  const button=useRef<HTMLButtonElement>(null);
  const bubblePrompt=contextPrompts[view];
  const ambient=["/today","/pantry","/recipes","/history"].includes(view);
  useEffect(()=>{
    const timer=window.setTimeout(()=>setAwake(true), 4200);
    return ()=>window.clearTimeout(timer);
  },[]);
  useEffect(()=>{
    if (!cooked) return;
    const timer=window.setTimeout(()=>setAnimation("celebrate"),0);
    return ()=>window.clearTimeout(timer);
  },[cooked]);
  useEffect(()=>{
    if (["idle","thinking","speaking","listening"].includes(animation)) return;
    const timer=window.setTimeout(()=>setAnimation("idle"),4000);
    return ()=>window.clearTimeout(timer);
  },[animation]);
  const close = useCallback(() => {
    setOpen(false); setAnimation("idle"); button.current?.focus();
  }, []);
  function show(value = "") {
    setPrompt(value); setOpen(true); setAwake(true); setAnimation("greeting"); setBubbleDismissed(true);
  }
  const hidden=blocked || view === "/assistant";
  return <>
    <div className="dadi-dock" hidden={hidden}>
      {!open && !minimized && !bubbleDismissed && preferences.guidance && preferences.mode !== "hidden" && ambient && bubblePrompt &&
        <button className="dadi-bubble" type="button" onClick={()=>show(bubblePrompt)}>{bubblePrompt}</button>}
      <button ref={button} className={`dadi-trigger ${minimized || preferences.mode === "hidden" ? "dadi-trigger-small" : ""}`} type="button"
        onClick={()=>open ? close() : show(preferences.guidance && !ambient ? bubblePrompt : "")} aria-label="Ask Dadi, open Cravo companion" aria-haspopup="dialog" aria-expanded={open}>
        {minimized || preferences.mode === "hidden" ? <Sparkles size={20} /> : <DadiVisual state={animation} animate={awake} paused={hidden} />}
        <span>Ask Dadi</span>
      </button>
      {!open && preferences.mode !== "hidden" && <button className="dadi-minimize icon-button" type="button"
        aria-label={minimized ? "Restore Dadi character" : "Minimize Dadi character"} onClick={()=>setMinimized(value=>!value)}>{minimized ? <Sparkles size={15}/> : <Minus size={16}/>}</button>}
    </div>
    {open && !hidden && <div className="dadi-conversation surface" role="dialog" aria-label="Ask Dadi"
      onKeyDown={event=>{if(event.key==="Escape") { event.stopPropagation(); close(); }}}>
      <div className="section-heading"><h2>Ask Dadi</h2><div className="form-actions">
        <button type="button" className="icon-button" aria-pressed={!preferences.readAloud} aria-label="Mute automatic responses" onClick={()=>{
          if (preferences.readAloud) window.speechSynthesis?.cancel();
          setDadiPreferences({...preferences,readAloud:!preferences.readAloud});
        }}>{preferences.readAloud ? <Volume2 size={17}/> : <VolumeX size={17}/>}</button>
        <button type="button" className="icon-button" onClick={close} aria-label="Close dialog"><X size={21}/></button>
      </div></div>
      <Assistant {...props} close={close} prompt={prompt} onState={setAnimation} />
    </div>}
  </>;
}
