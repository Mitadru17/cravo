import type { ReactNode } from "react";
import styles from "./insight-chart.module.css";

export const insightColors = ["#286a58", "#d39c3f", "#7c8cb8", "#bc705b", "#699d9c", "#947a9d"] as const;

export function InsightRing({ segments, total, children, label, progress }: {
  segments: {value:number; color:string; muted?:boolean}[]; total:number; children:ReactNode;
  label:string; progress?: {value:number; text:string};
}) {
  const percent = (value:number) => total > 0 ? Math.max(0, value / total * 100) : 0;
  return <div className={styles.ring} role={progress ? "progressbar" : "img"} aria-label={label}
    aria-valuemin={progress && 0} aria-valuemax={progress && 100} aria-valuenow={progress && Math.max(0,Math.min(100,progress.value))}
    aria-valuetext={progress?.text}>
    <svg viewBox="0 0 124 124" aria-hidden="true">
      <circle cx="62" cy="62" r="51" fill="none" stroke="currentColor" className={styles.track} strokeWidth="12" />
      {segments.map(({value,color,muted},index) => {
        const start = Math.min(100, segments.slice(0,index).reduce((sum, segment) => sum + percent(segment.value),0));
        const part = Math.min(100 - start, percent(value));
        return part > 0 ? <circle key={index} cx="62" cy="62" r="51" fill="none" stroke={color} strokeWidth="12"
          pathLength="100" strokeDasharray={`${part} ${100-part}`} strokeDashoffset={-start}
          transform="rotate(-90 62 62)" className={styles.segment} style={{opacity: muted ? .25 : 1}} /> : null;
      })}
    </svg>
    <div className={styles.center} aria-hidden="true">{children}</div>
  </div>;
}
