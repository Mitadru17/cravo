"use client";

import { ArrowRight, MessageCircle, Mic, Send, Volume2, VolumeX } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { DadiVisual, type DadiState } from "./dadi";
import { dadiCue, setDadiPreferences, speechLocale, useDadiPreferences, type DadiCue } from "./dadi-settings";
import { Alert, MealList, Modal } from "./common";
import { api, type Meal } from "./data";
import { navPaths, type Action } from "./phase3-data";
import { useDictation } from "./voice";

const gestures: DadiState[] = ["approve", "point_left", "greeting", "point_right"];

export function LivingDadi({ view, blocked, onMeal, onExpense }: {view:string;blocked:boolean;onMeal:(meal:Meal)=>void;onExpense:(amount:number|null)=>void}) {
  const prefs = useDadiPreferences();
  const [animation, setAnimation] = useState<DadiState>("idle");
  const [speaking, setSpeaking] = useState(false);
  const [caption, setCaption] = useState("");
  const [chat, setChat] = useState(false);
  const userGesture = useRef(false);
  const latest = useRef({message:"",time:0});
  const greeted = useRef(false);
  const currentSpeech = useRef<SpeechSynthesisUtterance | null>(null);
  const resting = useRef(0);
  const active = useRef(0);
  const visible = prefs.mode !== "hidden" && !blocked;

  useEffect(() => {
    function unlock() { userGesture.current = true; }
    window.addEventListener("pointerdown", unlock, true);
    window.addEventListener("keydown", unlock, true);
    return () => {
      window.removeEventListener("pointerdown", unlock, true);
      window.removeEventListener("keydown", unlock, true);
      window.speechSynthesis?.cancel();
      window.clearTimeout(resting.current);
    };
  }, []);

  useEffect(() => {
    if (prefs.readAloud) return;
    window.speechSynthesis?.cancel();
    currentSpeech.current = null;
    const reset = window.requestAnimationFrame(() => setSpeaking(false));
    return () => window.cancelAnimationFrame(reset);
  }, [prefs.readAloud]);

  useEffect(() => {
    function respond(event: Event) {
      const {message, state, aloud, explicit} = (event as CustomEvent<DadiCue>).detail;
      const instant = Date.now();
      if (!explicit && message && latest.current.message === message && instant - latest.current.time < 12000) return;
      if (!explicit && currentSpeech.current && !message) return;
      if (document.hidden) return;
      if (message) latest.current = {message,time:instant};
      active.current = instant + (message ? 7200 : 3600);
      setAnimation(state);
      setCaption(message);
      window.clearTimeout(resting.current);
      resting.current = window.setTimeout(() => {setAnimation("idle");setCaption("");}, message ? 7200 : 3600);
      const engine = window.speechSynthesis;
      if (!message || !aloud || !prefs.readAloud || !userGesture.current || !engine) return;
      if (currentSpeech.current && !explicit) return;
      engine.cancel();
      const text = message.replace(/₹\s*([\d,.]+)/g, "$1 rupees");
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = speechLocale(prefs.language);
      const voices = engine.getVoices();
      utterance.voice = voices.find(voice => prefs.voiceURI && voice.voiceURI === prefs.voiceURI)
        ?? voices.find(voice => voice.localService && voice.lang === utterance.lang)
        ?? voices.find(voice => voice.lang === utterance.lang)
        ?? null;
      utterance.rate = .89;
      utterance.pitch = .92;
      currentSpeech.current = utterance;
      utterance.onstart = () => {if (currentSpeech.current === utterance) setSpeaking(true);};
      utterance.onend = utterance.onerror = () => {
        if (currentSpeech.current !== utterance) return;
        currentSpeech.current = null; setSpeaking(false);
      };
      engine.speak(utterance);
    }
    window.addEventListener("cravo-dadi", respond);
    return () => window.removeEventListener("cravo-dadi", respond);
  }, [prefs.language, prefs.readAloud, prefs.voiceURI]);

  useEffect(() => {
    if (!visible || prefs.mode !== "auto") return;
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    let timer = 0;
    let end = 0;
    function schedule() {
      timer = window.setTimeout(() => {
        if (!motion.matches && !document.hidden && Date.now() >= active.current && !currentSpeech.current) {
          setAnimation(gestures[Math.floor(Math.random()*gestures.length)]);
          end = window.setTimeout(() => {if (Date.now() >= active.current) setAnimation("idle");}, 3300);
        }
        schedule();
      }, 9500 + Math.random()*8000);
    }
    schedule();
    return () => {window.clearTimeout(timer);window.clearTimeout(end);};
  }, [visible, prefs.mode]);

  useEffect(() => {
    if (view !== "/today" || greeted.current || !visible) return;
    const timeout = window.setTimeout(() => {
      greeted.current = true;
      if (Date.now() < active.current || document.hidden) return;
      setAnimation("greeting");
      resting.current = window.setTimeout(() => setAnimation("idle"), 3400);
    }, 700);
    return () => window.clearTimeout(timeout);
  }, [view, visible]);

  if (prefs.mode === "hidden") return null;
  const muted = !prefs.readAloud;
  return <><aside className="dadi-dock" aria-label="Dadi companion" hidden={blocked}>
    {caption && prefs.guidance && !chat && <p className="dadi-bubble" role="status">{caption}</p>}
    <button className="dadi-trigger" type="button" aria-haspopup="dialog" onClick={() => setChat(true)}>
      <DadiVisual state={speaking && !muted ? "speaking" : animation} paused={blocked || chat} />
      <span><MessageCircle size={14} aria-hidden /> Ask Dadi</span>
    </button>
    <button className="icon-button dadi-mute" type="button" aria-label={muted ? "Unmute Dadi" : "Mute Dadi"} aria-pressed={muted}
      title={muted ? "Unmute Dadi" : "Mute Dadi"} onClick={() => {
        if (!muted) {
          window.speechSynthesis?.cancel();
          currentSpeech.current = null;
          setSpeaking(false);
        }
        userGesture.current = true;
        setDadiPreferences({...prefs,readAloud:muted});
      }}>
      {muted ? <VolumeX size={15} /> : <Volume2 size={15} />}
    </button>
  </aside>
    {chat && !blocked && <DadiChat view={view} onClose={() => setChat(false)} onMeal={onMeal} onExpense={onExpense} />}
  </>;
}

type Reply = {message:string; actions:Action[]; result?:{meals:Meal[]} | null};
type Exchange = Reply & {question:string};
const prompts = {
  "/compare": ["Compare paneer prices", "Find biryani for delivery", "How much did I spend today?"],
  "/pantry": ["What’s in my pantry?", "Cook without spending", "Scan a receipt"],
  default: ["Cook without spending", "Compare milk prices", "Find biryani for delivery"],
};

function DadiChat({view,onClose,onMeal,onExpense}: {view:string;onClose:()=>void;onMeal:(meal:Meal)=>void;onExpense:(amount:number|null)=>void}) {
  const prefs = useDadiPreferences();
  const [rows,setRows] = useState<Exchange[]>();
  const [draft,setDraft] = useState("");
  const [pending,setPending] = useState("");
  const [error,setError] = useState("");
  const running = useRef<AbortController | null>(null);
  const end = useRef<HTMLDivElement>(null);
  const composer = useRef<HTMLTextAreaElement>(null);
  const voice = useDictation(value => setDraft(value.slice(0,500)), speechLocale(prefs.language));
  useEffect(() => {
    const stop = new AbortController();
    api<Exchange[]>("assistant/history","GET",undefined,stop.signal).then(setRows)
      .catch(() => {if (!stop.signal.aborted) setRows([]);});
    return () => {stop.abort();running.current?.abort();};
  }, []);
  useEffect(() => {end.current?.scrollIntoView({block:"nearest"});}, [rows,pending]);

  async function send(message: string) {
    const question = message.trim();
    if (!question || running.current) return;
    const stop = new AbortController();
    running.current = stop;
    setError(""); setDraft(""); setPending(question);
    try {
      const reply = await api<Reply>("assistant","POST",{message:question},stop.signal);
      setRows(values => [...(values ?? []),{...reply,question}].slice(-20));
      dadiCue(reply.message, "approve", true, true);
    } catch (failure) {
      if (!stop.signal.aborted) {
        setDraft(question);
        setError(failure instanceof Error ? failure.message : "Try sending that again.");
      }
    } finally {
      running.current = null;
      if (!stop.signal.aborted) {setPending("");composer.current?.focus();}
    }
  }

  const starters = prompts[view === "/pantry" || view === "/compare" ? view : "default"];
  return <Modal title="Ask Dadi" onClose={onClose} variant="dadi-chat">
    <div className="dadi-chat-thread" role="log" aria-live="polite" aria-label="Conversation with Dadi">
      {!rows && <p className="muted">Opening your conversation…</p>}
      {rows?.length === 0 && !pending && <div className="dadi-chat-welcome">
        <DadiVisual state="idle" animate={false} />
        <h3>What can I help with?</h3>
        <p className="muted">Ask about your pantry, food budget, or where to find a meal.</p>
        <div className="intent-suggestions">{starters.map(prompt =>
          <button type="button" key={prompt} onClick={() => void send(prompt)}>{prompt} <ArrowRight size={14} /></button>)}</div>
      </div>}
      {rows?.map((row,index) => <div className="dadi-turn" key={index}>
        <p className="dadi-user-message">{row.question}</p>
        <div className="dadi-reply"><strong>Dadi</strong><p>{row.message}</p>
          {!!row.result?.meals?.length && <MealList meals={row.result.meals.slice(0,3)} onMeal={meal => {onClose();onMeal(meal);}} />}
          {row.actions?.map(action => action.type === "expense" ?
            <button className="text-button" type="button" key={action.label} onClick={() => {onClose();onExpense(action.amount);}}>{action.label} <ArrowRight size={15} /></button> :
            navPaths.has(action.path) && <Link className="text-button" key={action.label}
              href={{pathname:action.path,query:action.query}} onClick={onClose}>{action.label} <ArrowRight size={15} /></Link>)}
        </div>
      </div>)}
      {pending && <div className="dadi-turn"><p className="dadi-user-message">{pending}</p><p className="dadi-reply muted">Dadi is checking…</p></div>}
      <div ref={end} />
    </div>
    <form className="dadi-composer" onSubmit={event => {event.preventDefault();void send(draft);}}>
      {error && <Alert>{error}</Alert>}
      <label><span className="sr-only">Message Dadi</span><textarea ref={composer} rows={2} maxLength={500} value={draft}
        placeholder="Ask about a meal, ingredient or price"
        onChange={event=>setDraft(event.target.value)} onKeyDown={event => {
          if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {event.preventDefault();void send(draft);}
        }} /></label>
      {prefs.voice && <button className="icon-button" type="button" onClick={voice.listen}
        aria-label={voice.listening ? "Stop dictation" : "Dictate message"}><Mic size={18} /></button>}
      <button className="button primary" type="submit" aria-label="Send message" disabled={!draft.trim() || !!pending || !rows}><Send size={17} /></button>
      {voice.message && <p role="status" className="muted">{voice.message}</p>}
    </form>
  </Modal>;
}
