"use client";

import type { ReactNode } from "react";
import { motion, useReducedMotion } from "motion/react";
import styles from "./insight-chart.module.css";

export const insightColors = ["#b91858", "#ba6b1b", "#6656a7", "#50803c", "#378b91", "#96738f"] as const;

export function InsightRing({ segments, total, children, label, progress, continuous = false }: {
  segments: {value:number; color:string; muted?:boolean; active?:boolean; id?:string}[]; total:number; children:ReactNode;
  label:string; progress?: {value:number; text:string}; continuous?: boolean;
}) {
  const reduced = useReducedMotion();
  const circumference = 2 * Math.PI * 51;
  const percent = (value:number) => total > 0 ? Math.max(0, value / total * 100) : 0;
  return <div className={styles.ring + (continuous ? " " + styles.continuousRing : "")} role={progress ? "progressbar" : "img"} aria-label={label}
    aria-valuemin={progress && 0} aria-valuemax={progress && 100} aria-valuenow={progress && Math.max(0,Math.min(100,progress.value))}
    aria-valuetext={progress?.text}>
    <svg viewBox="0 0 124 124" aria-hidden="true">
      <circle cx="62" cy="62" r="51" fill="none" stroke="currentColor" className={styles.track} strokeWidth="12" />
      <g transform="rotate(-90 62 62)">{segments.map(({value,color,muted,active,id},index) => {
        const start = Math.min(100, segments.slice(0,index).reduce((sum, segment) => sum + percent(segment.value),0));
        const part = Math.min(100 - start, percent(value));
        // The budget progress ring has one segment. A full-circumference
        // gap guarantees that its dash cannot repeat; both dash and track
        // use the same viewBox units and scale together at every size.
        const gap = continuous ? circumference : (100-part) / 100 * circumference;
        const length = continuous && part === 100 ? circumference + 1 : part / 100 * circumference;
        const dash = `${length} ${gap}`;
        const offset = -start / 100 * circumference;
        return <motion.circle key={id ?? index} data-segment={id} data-selected={active === undefined ? undefined : String(active)} cx="62" cy="62" r="51" fill="none" stroke={color} strokeWidth={active ? 16 : 12}
          strokeDasharray={dash} strokeDashoffset={offset}
          strokeLinecap={continuous ? "butt" : undefined}
          initial={reduced ? false : {strokeDasharray:`0 ${circumference}`,strokeDashoffset:offset,opacity:muted ? .30 : 1,strokeWidth:active ? 16 : 12}}
          animate={{strokeDasharray:dash,strokeDashoffset:offset,opacity:muted ? .30 : 1,strokeWidth:active ? 16 : 12}}
          transition={{duration:reduced ? 0 : .45,ease:[.23,1,.32,1]}}
          className={continuous ? styles.continuousSegment : styles.segment} />;
      })}</g>
    </svg>
    <div className={styles.center} aria-hidden="true">{children}</div>
  </div>;
}
