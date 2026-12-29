"use client";

import { OFFLINE } from "./offline";

import type { DadiState } from "./dadi";
import { useSyncExternalStore } from "react";

export type DadiPreferences = {
  mode: "auto" | "2d" | "hidden"; language: "en-IN" | "hi-IN" | "hinglish"; voice: boolean; readAloud: boolean; guidance: boolean; voiceURI: string;
};
export const speechLocale = (language: DadiPreferences["language"]) => language === "hinglish" ? "en-IN" : language;
/** Prefer the selected voice, then a natural-sounding voice matching the user's locale.
 * Voice names are vendor labels, not a guarantee of a particular engine or accent. */
export function chooseSpeechVoice(voices: SpeechSynthesisVoice[], locale: string, selected = "") {
  const available = OFFLINE ? voices.filter(voice=>voice.localService) : voices;
  const exact = available.find(voice => selected && voice.voiceURI === selected);
  if (exact) return exact;
  const requested = locale.toLowerCase();
  const base = requested.split("-")[0];
  const normalize = (lang:string)=>lang.toLowerCase().replaceAll("_","-");
  function score(voice: SpeechSynthesisVoice) {
    const lang = normalize(voice.lang);
    if (lang.split("-")[0] !== base) return -1;
    const premium = /natural|neural|enhanced|premium|wavenet/i.test(voice.name);
    return (lang === requested ? 100 : 20) + (premium ? 8 : 0) + (voice.localService ? 15 : 0) + (voice.default ? 1 : 0);
  }
  return [...available].filter(voice => score(voice) >= 0).sort((a,b)=>score(b)-score(a))[0] ?? null;
}

const defaults: DadiPreferences = { mode: "auto", language: "en-IN", voice: true, readAloud: false, guidance: true, voiceURI: "" };
const key = "cravo-dadi-preferences";
const listeners = new Set<() => void>();
let savedText: string | null = null;
let saved: DadiPreferences = defaults;
function current() {
  try {
    const raw = localStorage.getItem(key);
    if (raw === savedText) return saved;
    savedText = raw;
    saved = !raw ? defaults : { ...defaults, ...JSON.parse(raw) };
  } catch { return defaults; }
  return saved;
}
function subscribe(callback: () => void) {
  listeners.add(callback);
  window.addEventListener("storage", callback);
  return () => { listeners.delete(callback); window.removeEventListener("storage", callback); };
}
export function useDadiPreferences() {
  return useSyncExternalStore(subscribe, current, () => defaults);
}
export function setDadiPreferences(next: DadiPreferences) {
  try { localStorage.setItem(key, JSON.stringify(next)); }
  catch { return; }
  for (const callback of listeners) callback();
}

export type DadiCue = { message: string; state: DadiState; aloud: boolean; explicit: boolean };
export function dadiCue(message: string, state: DadiState = "approve", aloud = false, explicit = false) {
  window.dispatchEvent(new CustomEvent<DadiCue>("cravo-dadi", {detail:{message,state,aloud,explicit}}));
}
