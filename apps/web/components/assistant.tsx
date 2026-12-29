"use client";

import { OFFLINE } from "./offline";

import { ArrowRight, LoaderCircle, MessageCircle, Mic, RotateCcw, Send, Volume2, VolumeX, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { DadiVisual, type DadiState } from "./dadi";
import { chooseSpeechVoice, dadiCue, setDadiPreferences, speechLocale, useDadiPreferences, type DadiCue } from "./dadi-settings";
import { Alert, MealList } from "./common";
import { api, type Meal } from "./data";
import { navPaths, type Action } from "./phase3-data";
import { useDictation } from "./voice";
import styles from "./dadi-chat.module.css";

const gestures: DadiState[] = ["approve", "point_left", "greeting", "point_right"];

export function LivingDadi({ view, blocked, onMeal, onExpense }: {view:string;blocked:boolean;onMeal:(meal:Meal)=>void;onExpense:(amount:number|null)=>void}) {
  const prefs = useDadiPreferences();
  const [animation, setAnimation] = useState<DadiState>("idle");
  const [speaking, setSpeaking] = useState(false);
  const [caption, setCaption] = useState("");
  const [chat, setChat] = useState(false);
  const [chatDraft, setChatDraft] = useState("");
  const opener = useRef<HTMLButtonElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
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
      if (!message || !aloud || !explicit || !prefs.readAloud || !userGesture.current || !engine) return;
      if (currentSpeech.current && !explicit) return;
      engine.cancel();
      const text = message.replace(/₹\s*([\d,.]+)/g, "$1 rupees");
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = speechLocale(prefs.language);
      const voices = engine.getVoices();
      const selected = chooseSpeechVoice(voices, utterance.lang, prefs.voiceURI);
      if (OFFLINE && !selected) return;
      utterance.voice = selected;
      if (selected) utterance.lang = selected.lang;
      utterance.rate = .96;
      utterance.pitch = 1.01;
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
    if (!visible || prefs.mode !== "auto" || chat) return;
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
  }, [visible, prefs.mode, chat]);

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

  useEffect(() => {
    if (chat && !blocked) closeButton.current?.focus();
  }, [chat, blocked]);

  if (prefs.mode === "hidden") return null;
  const muted = !prefs.readAloud;
  function close() {
    setChat(false);
    window.requestAnimationFrame(() => opener.current?.focus({preventScroll:true}));
  }
  return <aside className={`dadi-dock ${styles.dock} ${chat ? styles.open : ""}`}
    role={chat ? "dialog" : undefined} aria-label={chat ? "Ask Dadi" : "Dadi companion"} hidden={blocked}
    onKeyDown={event => {if (chat && event.key === "Escape") {event.stopPropagation();event.preventDefault();close();}}}>
    {caption && prefs.guidance && !chat && <p className="dadi-bubble" role="status">{caption}</p>}
    <div className={styles.header}>
      <div className={styles.character}>
        <DadiVisual state={speaking && !muted ? "speaking" : animation} paused={blocked} interactive={chat} />
      </div>
      {chat ? <div className={styles.identity}>
        <h2>Dadi</h2><p>{speaking && !muted ? "Speaking…" : animation === "thinking" ? "Checking…" : "Your meal companion"}</p>
      </div> : <button ref={opener} className={styles.trigger} type="button" aria-haspopup="dialog" aria-expanded={false}
        onClick={() => {setChat(true);dadiCue("", "greeting", false, true);}}>
        <MessageCircle size={15} aria-hidden /> Ask Dadi
      </button>}
      <div className={styles.controls}>
        <button className={styles.icon} type="button" aria-label={muted ? "Unmute Dadi" : "Mute Dadi"} aria-pressed={muted}
          title={muted ? "Unmute Dadi" : "Mute Dadi"} onClick={() => {
            if (!muted) {
              window.speechSynthesis?.cancel();
              currentSpeech.current = null;
              setSpeaking(false);
            }
            userGesture.current = true;
            setDadiPreferences({...prefs,readAloud:muted});
          }}>{muted ? <VolumeX size={18} /> : <Volume2 size={18} />}</button>
        {chat && <button ref={closeButton} className={styles.icon} type="button" aria-label="Close dialog" title="Close chat" onClick={close}><X size={20} /></button>}
      </div>
    </div>
    {chat && !blocked && <DadiChat view={view} draft={chatDraft} setDraft={setChatDraft} onClose={close} onMeal={onMeal} onExpense={onExpense} />}
  </aside>;
}

type Reply = {message:string; actions:Action[]; result?:{meals:Meal[]; explanation_source?:string} | null};
type Exchange = Reply & {question:string};
const prompts = {
  "/compare": ["Compare paneer prices", "Find biryani for delivery", "How much did I spend today?"],
  "/pantry": ["What’s in my pantry?", "Cook without spending", "Scan a receipt"],
  "/history": ["How many calories today?", "How much did I spend today?", "Open my budget"],
  default: ["Cook without spending", "How many calories today?", "Compare paneer prices"],
};

function DadiChat({view,draft,setDraft,onClose,onMeal,onExpense}: {view:string;draft:string;setDraft:(value:string)=>void;onClose:()=>void;onMeal:(meal:Meal)=>void;onExpense:(amount:number|null)=>void}) {
  const prefs = useDadiPreferences();
  const [rows,setRows] = useState<Exchange[]>();
  const [historyError,setHistoryError] = useState(false);
  const [historyRevision,setHistoryRevision] = useState(0);
  const [clearConfirm,setClearConfirm] = useState(false);
  const [clearing,setClearing] = useState(false);
  const [pending,setPending] = useState("");
  const [error,setError] = useState("");
  const [retryable,setRetryable] = useState(false);
  const running = useRef<AbortController | null>(null);
  const end = useRef<HTMLDivElement>(null);
  const composer = useRef<HTMLTextAreaElement>(null);
  const voice = useDictation(value => setDraft(value.slice(0,500)), speechLocale(prefs.language));
  useEffect(() => {
    const stop = new AbortController();
    let disposed = false;
    const timeout = window.setTimeout(() => {
      if (!disposed) {setHistoryError(true);setRows([]);}
      stop.abort();
    }, 25000);
    api<Exchange[]>("assistant/history","GET",undefined,stop.signal).then(values => {
      if (!disposed && !stop.signal.aborted) setRows(values);
    }).catch(() => {if (!disposed && !stop.signal.aborted) {setHistoryError(true);setRows([]);}})
      .finally(()=>window.clearTimeout(timeout));
    return () => {disposed=true;window.clearTimeout(timeout);stop.abort();running.current?.abort();};
  }, [historyRevision]);
  useEffect(() => {end.current?.scrollIntoView({block:"nearest"});}, [rows,pending]);

  async function send(message: string) {
    const question = message.trim();
    if (!question || running.current || !rows) return;
    voice.stop();
    const stop = new AbortController();
    running.current = stop;
    setError(""); setRetryable(false); setDraft(""); setPending(question); setClearConfirm(false);
    dadiCue("", "thinking", false, true);
    const timeout = window.setTimeout(() => {
      if (running.current !== stop || stop.signal.aborted) return;
      // End the visible wait even if the network hangs. Preserve the request;
      // a retry is explicit because the server may have finished in the meantime.
      running.current = null;
      setPending("");setDraft(question);
      setError("Dadi didn’t respond in time. You can retry this question.");setRetryable(true);
      dadiCue("", "concern", false, true);
      stop.abort();
    }, 30000);
    try {
      const reply = await api<Reply>("assistant","POST",{message:question},stop.signal);
      if (stop.signal.aborted) return;
      setRows(values => [...(values ?? []),{...reply,question}].slice(-20));
      dadiCue(reply.message, "approve", false, true);
    } catch (failure) {
      if (!stop.signal.aborted) {
        setDraft(question);
        setError(failure instanceof Error ? failure.message : "Try sending that again.");setRetryable(true);
      }
    } finally {
      window.clearTimeout(timeout);
      if (running.current === stop) running.current = null;
      if (!stop.signal.aborted) {setPending("");composer.current?.focus();}
    }
  }

  async function clearHistory() {
    if (running.current || !rows) return;
    voice.stop();
    const stop = new AbortController();
    running.current = stop;
    setError(""); setRetryable(false);setClearing(true);
    const timeout = window.setTimeout(()=>{
      if (running.current !== stop || stop.signal.aborted) return;
      running.current = null;setClearing(false);setError("Could not confirm that history was cleared. Reload history to check.");
      stop.abort();
    },25000);
    try {
      await api("assistant/history","DELETE",undefined,stop.signal);
      if (!stop.signal.aborted) {setRows([]); setClearConfirm(false); setHistoryError(false);}
    } catch (failure) {
      if (!stop.signal.aborted) setError(failure instanceof Error ? failure.message : "Could not clear your conversation.");
    } finally {
      window.clearTimeout(timeout);
      if (running.current === stop) running.current = null;
      if (!stop.signal.aborted) setClearing(false);
    }
  }

  const starters = prompts[view === "/pantry" || view === "/compare" || view === "/history" ? view : "default"];
  return <>
    <div className={styles.body}>
      <div className={styles.context}>
        <span>Conversation</span>
        {!!rows?.length && <button type="button" className={styles.clear} disabled={!!pending || clearing}
          onClick={() => setClearConfirm(true)}><RotateCcw size={14} /> Clear chat</button>}
      </div>
      {clearConfirm && <div className={styles.confirm} role="group" aria-label="Clear chat confirmation">
        <p>Remove this conversation history? Your meals and spending stay unchanged.</p>
        <div><button type="button" className="button secondary" disabled={clearing} onClick={() => setClearConfirm(false)}>Cancel</button>
          <button type="button" className="button danger-button" disabled={clearing} onClick={() => void clearHistory()}>{clearing ? "Clearing…" : "Clear history"}</button></div>
      </div>}
    <div className="dadi-chat-thread" role="log" aria-live="polite" aria-label="Conversation with Dadi">
      {!rows && <p className="muted" role="status">Opening your conversation…</p>}
      {historyError && <div className={styles.historyNotice}><Alert>Previous messages couldn’t load. You can still ask a new question.</Alert>
        <button className="text-button" type="button" disabled={!!pending || clearing} onClick={() => {setRows(undefined);setHistoryError(false);setHistoryRevision(value => value+1);}}>Reload history</button>
      </div>}
      {rows?.length === 0 && !pending && !clearing && <div className="dadi-chat-welcome">
        <h3>What can I help with?</h3>
        <p>Choose a suggestion or ask your own question.</p>
      </div>}
      {rows?.map((row,index) => <div className="dadi-turn" key={index}>
        <p className="dadi-user-message">{row.question}</p>
        <div className="dadi-reply"><strong>Dadi</strong><p>{row.message}</p>
          {prefs.readAloud && <button className="text-button" type="button" onClick={()=>dadiCue(row.message,"speaking",true,true)}><Volume2 size={14} /> Read reply</button>}
          {row.result?.explanation_source && <small className={styles.source}>{row.result.explanation_source === "template" ? "Rule-based · checked against your data" : "AI-assisted · checked against your data"}</small>}
          {!!row.result?.meals?.length && <MealList meals={row.result.meals.slice(0,3)} onMeal={meal => {onClose();onMeal(meal);}} />}
          {row.actions?.map(action => action.type === "expense" ?
            <button className="text-button" type="button" key={action.label} onClick={() => {onClose();onExpense(action.amount);}}>{action.label} <ArrowRight size={15} /></button> :
            navPaths.has(action.path) && <Link className="text-button" key={action.label}
              href={{pathname:action.path,query:action.query}} onClick={onClose}>{action.label} <ArrowRight size={15} /></Link>)}
        </div>
      </div>)}
      {pending && <div className="dadi-turn"><p className="dadi-user-message">{pending}</p>
        <p className={`dadi-reply ${styles.waiting}`} role="status"><LoaderCircle size={16} aria-hidden /> Dadi is checking…</p></div>}
      <div ref={end} />
    </div>
    </div>
    <div className={styles.quickActions} role="group" aria-label="Quick questions">
      {starters.map(prompt => <button type="button" key={prompt} disabled={!rows || !!pending || clearing} onClick={() => void send(prompt)}>{prompt} <ArrowRight size={14} aria-hidden /></button>)}
    </div>
    <form className="dadi-composer" onSubmit={event => {event.preventDefault();void send(draft);}}>
      {error && <div className={styles.error}><Alert>{error}</Alert>
        {retryable && draft.trim() && <button type="button" className={styles.retry} onClick={()=>void send(draft)} disabled={!!pending || clearing}>Retry question <ArrowRight size={14} /></button>}
      </div>}
      <label><span className="sr-only">Message Dadi</span><textarea ref={composer} rows={2} maxLength={500} value={draft}
        placeholder="Ask Dadi…" disabled={clearing || !!pending}
        onChange={event=>{voice.stop();setDraft(event.target.value);}} onKeyDown={event => {
          if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {event.preventDefault();void send(draft);}
        }} /></label>
      {prefs.voice && <button className="icon-button" type="button" onClick={voice.listen}
        disabled={clearing || !!pending} aria-pressed={voice.listening} aria-label={voice.listening ? "Stop dictation" : "Dictate message"}><Mic size={18} /></button>}
      <button className="button primary" type="submit" aria-label="Send message" disabled={!draft.trim() || !!pending || !rows || clearing}><Send size={17} /></button>
      {voice.message && <p role="status" className="muted">{voice.message}</p>}
    </form>
  </>;
}
