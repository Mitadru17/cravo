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
      const asset = await fetch(base + data.model, { method: "HEAD" });
      return asset.ok && !asset.headers.get("content-type")?.includes("text/html") ? data : null;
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

export function DadiVisual({ state, animate = true, paused = false }: { state: DadiState; animate?:boolean; paused?:boolean }) {
  const prefs = useDadiPreferences();
  const [manifest, setManifest] = useState<DadiManifest | null>(null);
  const [visible, setVisible] = useState(true);
  const [canAnimate, setCanAnimate] = useState(false);
  useEffect(() => {
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    const updateMotion = () => setCanAnimate(!preference.matches && (navigator.hardwareConcurrency ?? 4) >= 4);
    const updateVisibility = () => setVisible(!document.hidden);
    updateMotion();
    updateVisibility();
    preference.addEventListener("change", updateMotion);
    document.addEventListener("visibilitychange", updateVisibility);
    return () => {
      preference.removeEventListener("change", updateMotion);
      document.removeEventListener("visibilitychange", updateVisibility);
    };
  }, []);
  useEffect(() => {
    if (prefs.mode !== "auto" || !canAnimate || !animate) return;
    let alive = true;
    let stop = () => {};
    let started = false;
    const load = () => void getManifest().then(value => {if (alive) setManifest(value);});
    function wake() {
      if (started) return;
      started = true;
      if (typeof window.requestIdleCallback === "function") {
        const frame = window.requestIdleCallback(load,{timeout:1300});
        stop = () => window.cancelIdleCallback(frame);
      } else {
        const job = window.setTimeout(load,400);
        stop = () => window.clearTimeout(job);
      }
    }
    const desktop = window.matchMedia("(min-width: 801px)");
    const timer = desktop.matches ? window.setTimeout(wake,1600) : 0;
    window.addEventListener("pointerdown",wake,{once:true,passive:true});
    window.addEventListener("keydown",wake,{once:true});
    return () => {
      alive=false;
      window.clearTimeout(timer);stop();
      window.removeEventListener("pointerdown",wake);
      window.removeEventListener("keydown",wake);
    };
  }, [canAnimate, prefs.mode, animate]);
  if (prefs.mode === "hidden") return null;
  return <div className="dadi-visual" data-dadi-state={state} aria-hidden="true">
    {prefs.mode === "auto" && manifest && canAnimate ? <DadiBoundary><DadiModel state={state} manifest={manifest} paused={paused || !visible} /></DadiBoundary> : <DadiMark size={112} />}
  </div>;
}
