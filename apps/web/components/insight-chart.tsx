"use client";

import type { ReactNode } from "react";
import { motion, useReducedMotion } from "motion/react";
import styles from "./insight-chart.module.css";

export const insightColors = ["#286a58", "#d39c3f", "#7c8cb8", "#bc705b", "#699d9c", "#947a9d"] as const;

export function InsightRing({ segments, total, children, label, progress }: {
  segments: {value:number; color:string; muted?:boolean; active?:boolean; id?:string}[]; total:number; children:ReactNode;
  label:string; progress?: {value:number; text:string};
}) {
  const reduced = useReducedMotion();
  const circumference = 2 * Math.PI * 51;
  const percent = (value:number) => total > 0 ? Math.max(0, value / total * 100) : 0;
  return <div className={styles.ring} role={progress ? "progressbar" : "img"} aria-label={label}
    aria-valuemin={progress && 0} aria-valuemax={progress && 100} aria-valuenow={progress && Math.max(0,Math.min(100,progress.value))}
    aria-valuetext={progress?.text}>
    <svg viewBox="0 0 124 124" aria-hidden="true">
      <circle cx="62" cy="62" r="51" fill="none" stroke="currentColor" className={styles.track} strokeWidth="12" />
      <g transform="rotate(-90 62 62)">{segments.map(({value,color,muted,active,id},index) => {
        const start = Math.min(100, segments.slice(0,index).reduce((sum, segment) => sum + percent(segment.value),0));
        const part = Math.min(100 - start, percent(value));
        const dash = `${part / 100 * circumference} ${(100-part) / 100 * circumference}`;
        const offset = -start / 100 * circumference;
        return <motion.circle key={id ?? index} data-segment={id} data-selected={active === undefined ? undefined : String(active)} cx="62" cy="62" r="51" fill="none" stroke={color} strokeWidth={active ? 16 : 12}
          strokeDasharray={dash} strokeDashoffset={offset}
          initial={reduced ? false : {strokeDasharray:`0 ${circumference}`,strokeDashoffset:offset,opacity:muted ? .30 : 1,strokeWidth:active ? 16 : 12}}
          animate={{strokeDasharray:dash,strokeDashoffset:offset,opacity:muted ? .30 : 1,strokeWidth:active ? 16 : 12}}
          transition={{duration:reduced ? 0 : .45,ease:[.23,1,.32,1]}}
          className={styles.segment} />;
      })}</g>
    </svg>
    <div className={styles.center} aria-hidden="true">{children}</div>
  </div>;
}
