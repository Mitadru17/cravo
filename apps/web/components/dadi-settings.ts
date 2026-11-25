"use client";

import { useSyncExternalStore } from "react";

export type DadiPreferences = {
  mode: "auto" | "2d" | "hidden"; language: "en-IN" | "hi-IN" | "hinglish"; voice: boolean; readAloud: boolean; guidance: boolean;
};
export const speechLocale = (language: DadiPreferences["language"]) => language === "hinglish" ? "en-IN" : language;
const defaults: DadiPreferences = { mode: "auto", language: "en-IN", voice: true, readAloud: false, guidance: true };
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
