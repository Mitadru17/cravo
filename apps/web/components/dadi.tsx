"use client";

import dynamic from "next/dynamic";
import Image from "next/image";
import { Component, type ReactNode, useEffect, useState } from "react";
import { useDadiPreferences } from "./dadi-settings";

export type DadiState = "idle" | "greeting" | "listening" | "thinking" | "speaking" | "point_left" | "point_right" |
  "approve" | "concern" | "celebrate" | "cooking_guide" | "goodbye";
type Vector = [number, number, number];
export type DadiManifest = {
  assetVersion: string; model: string; fallback: string; defaultAnimation: DadiState;
  animations: { name: DadiState; loop: boolean }[];
  cameras: { portrait: { position: Vector; target: Vector; verticalFovDegrees: number } };
  scale: { unitScale: number };
};
const base = "/characters/dadi/";
const DadiModel = dynamic(() => import("./dadi-model"), { ssr: false, loading: () => <DadiMark size={112} /> });
let checked: Promise<DadiManifest | null> | undefined;

function getManifest() {
  return checked ??= (async () => {
    try {
      const response = await fetch(base + "character-manifest.json");
      if (!response.ok) return null;
      const data = await response.json() as DadiManifest;
      const camera = data.cameras?.portrait;
      if (!data.assetVersion || data.model !== "dadi.glb" || data.fallback !== "dadi-fallback.webp"
        || !Number.isFinite(data.scale?.unitScale) || data.scale.unitScale <= 0 || !Array.isArray(data.animations)
        || !camera || ![camera.position, camera.target].every(vector =>
          Array.isArray(vector) && vector.length === 3 && vector.every(Number.isFinite))
        || !Number.isFinite(camera.verticalFovDegrees) || camera.verticalFovDegrees <= 0) return null;
      return data;
    } catch { return null; }
  })();
}

export function DadiMark({ size = 34 }: { size?: number }) {
  return <Image src={base + "dadi-fallback.webp"} width={Math.round(size * 608 / 688)} height={size} alt="" />;
}

class DadiBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? <DadiMark size={112} /> : this.props.children; }
}

export function DadiVisual({ state, animate = true, paused = false, interactive = false }: { state: DadiState; animate?:boolean; paused?:boolean; interactive?:boolean }) {
  const prefs = useDadiPreferences();
  const [manifest, setManifest] = useState<DadiManifest | null>(null);
  const [visible, setVisible] = useState(true);
  const [canAnimate, setCanAnimate] = useState(false);
  const [desktop, setDesktop] = useState(false);
  useEffect(() => {
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    const screen=window.matchMedia("(min-width: 801px)");
    const connection=(navigator as Navigator & {connection?:{saveData?:boolean;effectiveType?:string}}).connection;
    const updateMotion = () => setCanAnimate(!preference.matches && (navigator.hardwareConcurrency ?? 4) >= 4 &&
      (interactive || (!connection?.saveData && !["slow-2g","2g"].includes(connection?.effectiveType ?? ""))));
    const updateScreen=()=>setDesktop(screen.matches);
    const updateVisibility = () => setVisible(!document.hidden);
    updateMotion();
    updateScreen();
    updateVisibility();
    preference.addEventListener("change", updateMotion);
    screen.addEventListener("change",updateScreen);
    document.addEventListener("visibilitychange", updateVisibility);
    return () => {
      preference.removeEventListener("change", updateMotion);
      screen.removeEventListener("change",updateScreen);
      document.removeEventListener("visibilitychange", updateVisibility);
    };
  }, [interactive]);
  useEffect(() => {
    if (prefs.mode !== "auto" || !canAnimate || !animate || !visible || paused || (!desktop && !interactive)) return;
    let alive=true;
    const load=()=>void getManifest().then(value=>{if(alive)setManifest(value);});
    // Avoid competing with first paint/API calls. Mobile requests 3D only if the chat opens.
    let stop=()=>{};
    const timer=window.setTimeout(()=>{
      if(typeof window.requestIdleCallback==="function" && !interactive) {
        const frame=window.requestIdleCallback(load,{timeout:1800});
        stop=()=>window.cancelIdleCallback(frame);
      } else load();
    },interactive?0:3000);
    return ()=>{alive=false;window.clearTimeout(timer);stop();};
  },[canAnimate,prefs.mode,animate,visible,paused,desktop,interactive]);
  if (prefs.mode === "hidden") return null;
  return <div className="dadi-visual" data-dadi-state={state} aria-hidden="true">
    {prefs.mode === "auto" && manifest && canAnimate && (desktop || interactive) ? <DadiBoundary><DadiModel state={state} manifest={manifest} paused={paused || !visible} /></DadiBoundary> : <DadiMark size={112} />}
  </div>;
}
