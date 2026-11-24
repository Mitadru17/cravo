"use client";

import { ArrowRight, Mic, Send, Sparkles, Volume2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Alert, AsyncForm, MealList, Modal } from "./common";
import { api, type Meal, type Result } from "./data";
import { navPaths, type Action } from "./phase3-data";
import { useDictation } from "./voice";
import { DadiMark, DadiVisual, type DadiState } from "./dadi";
import { useDadiPreferences } from "./dadi-settings";

type Exchange = {question: string;message:string;result:Result|null;actions:Action[]};
type Props = {onMeal:(meal:Meal)=>void;onExpense:(amount:number|null)=>void;close?:()=>void;activeRecipe?:string};

export function Assistant({ onMeal,onExpense,close,activeRecipe }: Props) {
  const [question,setQuestion]=useState("");
  const [exchanges,setExchanges]=useState<Exchange[]>([]);
  const [error,setError]=useState("");
  const preferences = useDadiPreferences();
  const [language,setLanguage]=useState(preferences.language);
  const [awaiting, setAwaiting] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [emotion, setEmotion] = useState<DadiState>("greeting");
  const { listening, message, setMessage, listen } = useDictation(setQuestion, language);
  const [ready,setReady]=useState(false);
  const thread=useRef<HTMLDivElement>(null);
  const router=useRouter();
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
    speech.lang=language;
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
    <DadiVisual state={listening ? "listening" : speaking ? "speaking" : awaiting ? "thinking" : emotion} />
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
        <input name="message" required maxLength={500} value={question} onChange={event=>setQuestion(event.target.value)}
          placeholder="I have ₹80 and 10 minutes…" /></label>
        <button className="button primary" disabled={busy || !question.trim()} aria-label="Send request"><Send size={18} />{busy?"Checking…":"Send"}</button></div>
      {preferences.voice && <div className="voice-tools"><button type="button" className="button secondary" disabled={busy} onClick={listen}><Mic size={16} />{listening?"Stop listening":"Use microphone"}</button>
        <label><span className="sr-only">Voice language</span><select value={language} onChange={event=>setLanguage(event.target.value as typeof language)}>
          <option value="en-IN">English (India)</option><option value="hi-IN">Hindi</option></select></label></div>}
      {message && <p className="muted" role="status">{message}</p>}
    </>}</AsyncForm>
  </section>;
}

export function FloatingCompanion(props:Props) {
  const [open,setOpen]=useState(false);
  const preferences = useDadiPreferences();
  return <>
    <button type="button" className="companion-trigger" onClick={()=>setOpen(true)} aria-label="Ask Dadi, open Cravo companion"
      aria-haspopup="dialog" aria-expanded={open}>
      {preferences.mode === "hidden" ? <Sparkles size={19} /> : <DadiMark />}
      <span>Ask Dadi</span>
    </button>
    {open && <Modal title="Ask Dadi" onClose={()=>setOpen(false)} variant="companion-panel">
      <Assistant {...props} close={()=>setOpen(false)} />
    </Modal>}
  </>;
}
