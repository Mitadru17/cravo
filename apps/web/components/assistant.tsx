"use client";

import { ArrowRight, Mic, Send, Sparkles, Volume2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Alert, AsyncForm, MealList, Modal } from "./common";
import { api, type Meal, type Result } from "./data";
import { navPaths, type Action } from "./phase3-data";

type Exchange = {question: string;message:string;result:Result|null;actions:Action[]};
type SpeechInput = {
  lang:string; interimResults:boolean; start:()=>void; stop:()=>void;
  onresult: (event:{results:ArrayLike<ArrayLike<{transcript:string}>>})=>void;
  onerror:()=>void; onend:()=>void;
};
type SpeechWindow = Window & {SpeechRecognition?:new()=>SpeechInput;webkitSpeechRecognition?:new()=>SpeechInput};
type Props = {onMeal:(meal:Meal)=>void;onExpense:(amount:number|null)=>void;close?:()=>void};

export function Assistant({ onMeal,onExpense,close }: Props) {
  const [question,setQuestion]=useState("");
  const [exchanges,setExchanges]=useState<Exchange[]>([]);
  const [error,setError]=useState("");
  const [listening,setListening]=useState(false);
  const [language,setLanguage]=useState("en-IN");
  const [message,setMessage]=useState("");
  const [ready,setReady]=useState(false);
  const voice=useRef<SpeechInput|null>(null);
  const thread=useRef<HTMLDivElement>(null);
  const router=useRouter();
  const browser=typeof window === "undefined"?null:window as SpeechWindow;
  const Engine=browser?.SpeechRecognition ?? browser?.webkitSpeechRecognition;
  useEffect(()=>{
    const abort=new AbortController();
    api<Exchange[]>("assistant/history","GET",undefined,abort.signal).then(setExchanges)
      .catch(error=>{if(!abort.signal.aborted)setError(error.message);})
      .finally(()=>{if(!abort.signal.aborted)setReady(true);});
    return ()=>{
      abort.abort();voice.current?.stop();
      if("speechSynthesis" in window) window.speechSynthesis.cancel();
    };
  },[]);
  useEffect(()=>{if(thread.current) thread.current.scrollTop=thread.current.scrollHeight;},[exchanges]);

  function listen() {
    if (listening) {voice.current?.stop();return;}
    if (!Engine) {setMessage("Voice input is unavailable here. You can type your request.");return;}
    try {
      const input=new Engine();
      voice.current=input;input.lang=language;input.interimResults=false;
      input.onresult=event=>{setQuestion(event.results[0][0].transcript);setMessage("Review the transcript and send it when ready.");};
      input.onerror=()=>{setListening(false);setMessage("No transcript received. Check microphone permission or type your request.");};
      input.onend=()=>setListening(false);
      input.start();setListening(true);setMessage("Listening…");
    } catch {setListening(false);setMessage("The microphone could not start. You can type your request.");}
  }
  function speak(text:string) {
    if (!browser || !("speechSynthesis" in browser)) {setMessage("Audio playback is unavailable in this browser.");return;}
    browser.speechSynthesis.cancel();
    const speech=new SpeechSynthesisUtterance(text);
    speech.lang=language;browser.speechSynthesis.speak(speech);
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
    {ready && !exchanges.length && <><h2>What are you in the mood for?</h2>
      <p>Tell me your budget, time, equipment or an ingredient you’d like to use.</p>
      <div className="chips">{["High-protein dinner under ₹80","I only have a kettle","Compare cooking and delivery"].map(example=>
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
      const reply=await api<Omit<Exchange,"question">>("assistant","POST",{message:question});
      setExchanges(current=>[...current,{question,...reply}].slice(-20));setQuestion("");setMessage("");
    }}>{busy=><>
      <div className="assistant-input"><label><span className="sr-only">Ask Cravo</span>
        <input name="message" required maxLength={500} value={question} onChange={event=>setQuestion(event.target.value)}
          placeholder="I have ₹80 and 10 minutes…" /></label>
        <button className="button primary" disabled={busy || !question.trim()} aria-label="Send request"><Send size={18} />{busy?"Checking…":"Send"}</button></div>
      <div className="voice-tools"><button type="button" className="button secondary" disabled={busy} onClick={listen}><Mic size={16} />{listening?"Stop listening":"Use microphone"}</button>
        <label><span className="sr-only">Voice language</span><select value={language} onChange={event=>setLanguage(event.target.value)}>
          <option value="en-IN">English (India)</option><option value="hi-IN">Hindi</option></select></label></div>
      {message && <p className="muted" role="status">{message}</p>}
    </>}</AsyncForm>
  </section>;
}

export function FloatingCompanion(props:Props) {
  const [open,setOpen]=useState(false);
  return <>
    <button type="button" className="companion-trigger" onClick={()=>setOpen(true)} aria-label="Ask Cravo, open Cravo companion"
      aria-haspopup="dialog" aria-expanded={open}>
      <svg width="34" height="34" viewBox="0 0 42 42" aria-hidden="true" fill="none">
        <path d="M10 16c-2.5 1.8-4 4.6-4 7.7C6 31 12.5 35 21 35s15-4 15-11.3c0-3.1-1.5-5.9-4-7.7" fill="#ECC56F"/>
        <ellipse cx="21" cy="17" rx="13" ry="5" fill="#F9E8B4"/>
        <path d="M21 15c-.7-5 3.5-8.4 8.7-8.3-1.2 4.7-4.1 7.6-8.7 8.3Z" fill="#74A682"/>
        <path d="M20.5 15.4c-4.7.2-7.4-1.7-8.8-5.2 4.5-.5 7.8 1.2 8.8 5.2Z" fill="#A5C199"/>
        <g className="companion-eyes" fill="#192E27"><circle cx="15.5" cy="24.5" r="1.7"/><circle cx="26.5" cy="24.5" r="1.7"/></g>
        <path d="M18 28c1.4 1.6 4.6 1.6 6 0" stroke="#192E27" strokeWidth="1.3" strokeLinecap="round"/>
      </svg>
      <span>Ask Cravo</span>
    </button>
    {open && <Modal title="Ask Cravo" onClose={()=>setOpen(false)} variant="companion-panel">
      <Assistant {...props} close={()=>setOpen(false)} />
    </Modal>}
  </>;
}
