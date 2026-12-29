"use client";

import { useAnimations, useGLTF } from "@react-three/drei";
import { Canvas, useThree } from "@react-three/fiber";
import { Suspense, useEffect, useRef, useState, useCallback } from "react";
import { type AnimationAction, Group, LoopOnce, LoopRepeat } from "three";
import { DadiMark, type DadiManifest, type DadiState } from "./dadi";

const blend = 0.2;
// Chest-up framing for the small fixed companion stage. The manifest's wider
// portrait is suitable for full gestures but wastes face detail in a chat header.
const portraitTarget: [number,number,number] = [0, 1.18, 0];
const portraitPosition: [number,number,number] = [-0.11, 1.24, 1.72];

function playClip(action: AnimationAction, loop: boolean) {
  action.clampWhenFinished = !loop;
  return action.setLoop(loop ? LoopRepeat : LoopOnce, loop ? Infinity : 1).reset().play();
}

function Character({ manifest, state, onReady }: { manifest: DadiManifest; state: DadiState; onReady: () => void }) {
  const model = useGLTF(`/characters/dadi/${manifest.model}`, false, false);
  const root = useRef<Group>(null);
  const { actions, mixer } = useAnimations(model.animations, root);
  const { camera } = useThree();
  useEffect(() => { camera.lookAt(...portraitTarget);onReady(); }, [camera, manifest, onReady]);
  useEffect(() => {
    const idle = actions[manifest.defaultAnimation];
    const spec = manifest.animations.find(animation => animation.name === state);
    const clip = spec ? actions[state] ?? idle : idle;
    if (!clip) return;
    playClip(clip, clip === idle || spec?.loop === true).fadeIn(blend);
    function returnToIdle({ action }: { action: AnimationAction }) {
      if (action !== clip || !idle || action === idle) return;
      playClip(idle, true).crossFadeFrom(action, blend, false);
    }
    mixer.addEventListener("finished", returnToIdle);
    return () => {
      mixer.removeEventListener("finished", returnToIdle);
      clip.fadeOut(blend);
      if (idle !== clip && idle?.isRunning()) idle.fadeOut(blend);
    };
  }, [actions, manifest, mixer, state]);
  return <group ref={root} scale={manifest.scale.unitScale}><primitive object={model.scene} /></group>;
}

function IdleFrames({active}:{active:boolean}) {
  const invalidate = useThree(state=>state.invalidate);
  useEffect(()=>{
    if (!active) return;
    const timer=window.setInterval(invalidate,85);
    return ()=>window.clearInterval(timer);
  },[active,invalidate]);
  return null;
}

export default function DadiModel(props: { manifest: DadiManifest; state: DadiState; paused?:boolean }) {
  const idle=props.state === "idle";
  const [ready, setReady] = useState(false);
  const onReady = useCallback(() => setReady(true), []);
  return <div className="dadi-model" data-rendered={ready}>
    {!ready && <div className="dadi-model-preview"><DadiMark size={112} /></div>}
    <Canvas frameloop={props.paused ? "never" : idle ? "demand" : "always"} dpr={[1, 1.35]} camera={{ position: portraitPosition, fov: 31 }}
    gl={{ alpha: true, antialias: false, powerPreference: "low-power" }} fallback={null}>
    <hemisphereLight args={[0xfff7e7, 0xaaa2a0, 2]} /><directionalLight position={[2, 3, 2]} intensity={2.2} />
    <Suspense fallback={null}><Character {...props} onReady={onReady} /></Suspense>
    <IdleFrames active={idle && !props.paused} />
  </Canvas></div>;
}
