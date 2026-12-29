"use client";

import Link from "next/link";
import { useState } from "react";
import { motion, useReducedMotion } from "motion/react";
import { Flame, Dumbbell, Wheat, Droplets, Leaf, Plus, Target } from "lucide-react";
import { InsightRing, insightColors } from "./insight-chart";
import { type History, type Nutrients } from "./data";
import styles from "./nutrition.module.css";

const macros = [
  ["protein", "Protein"], ["carbs", "Carbs"], ["fat", "Fat"], ["fibre", "Fibre"],
] as const;
const allKeys = ["calories", ...macros.map(([key]) => key)] as (keyof Nutrients)[];
const number = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 1 });
const rounded = (value: number) => Math.round(value * 10) / 10;

type Summary = Nutrients & { day: string; count: number; incomplete_count: number };

export function nutritionForDate(history: History, day: string): Summary {
  const daily = history.daily.find(row => row.day === day);
  const logs = history.logs.filter(log => log.day === day);
  const incomplete = logs.filter(log => log.nutrition_complete !== true).length;
  if (daily) return { ...daily, incomplete_count: daily.incomplete_count ?? incomplete };
  const totals = Object.fromEntries(allKeys.map(key => [
    key, rounded(logs.reduce((sum, meal) => sum + (meal.nutrition[key] ?? 0), 0)),
  ])) as Nutrients;
  return { ...totals, day, count: logs.length, incomplete_count: incomplete };
}

export function NutritionSummary({ summary, target, showTarget = true, onTarget, showLog = false }: {
  summary: Summary; target?: number | null; showTarget?: boolean; onTarget?: () => void; showLog?: boolean;
}) {
  const reduced = useReducedMotion();
  const hasTarget = showTarget && target != null && target > 0;
  const uncertain = summary.incomplete_count > 0;
  const percent = hasTarget ? Math.round(summary.calories / target * 100) : null;
  const [selected, setSelected] = useState<keyof Nutrients>("protein");
  const [showRemaining,setShowRemaining] = useState(false);
  const remainingMode = showRemaining && hasTarget && !uncertain;
  const energyValue = remainingMode ? Math.max(0,rounded(target - summary.calories)) : summary.calories;
  const energyPercent = remainingMode ? Math.round(energyValue / target * 100) : percent;
  const macroData = macros.map(([key, label], index) => ({key,label,value:summary[key],color:insightColors[index]}));
  const macroTotal = macroData.slice(0,3).reduce((sum, item) => sum + item.value, 0);
  const icons = [Dumbbell,Wheat,Droplets,Leaf];
  const selectedMacro = macroData.find(item => item.key === selected)!;
  // Fibre is part of total carbohydrate. Split its arc inside carbs so the
  // complete ring remains protein + carbs + fat, never protein + carbs + fat + fibre.
  const fibreArc = Math.min(Math.max(0,summary.fibre),Math.max(0,summary.carbs));
  const macroSegments = [
    {id:"protein",value:summary.protein,color:insightColors[0]},
    {id:"carbs",value:Math.max(0,summary.carbs-fibreArc),color:insightColors[1]},
    {id:"fibre",value:fibreArc,color:insightColors[3]},
    {id:"fat",value:summary.fat,color:insightColors[2]},
  ].map(item=>{
    const active=selected===item.id || selected==="carbs" && item.id==="fibre";
    return {...item,active,muted:!active};
  });
  return <div className={styles.summary}>
    <div className={styles.energyRow}>
      <InsightRing segments={hasTarget && !uncertain ? [{value:energyValue,color:remainingMode?"#50803c":"#b91858"}] : []}
        total={hasTarget ? target : 0} label={hasTarget && !uncertain ? remainingMode?"Remaining daily calorie target":"Daily calorie target progress" : `${number.format(summary.calories)} estimated kcal logged`}
        progress={hasTarget && !uncertain ? {value:energyPercent!,text:`${number.format(energyValue)} of ${number.format(target)} kcal ${remainingMode?"remaining":"logged"} (${energyPercent}%)`} : undefined}>
        <strong className={styles.energyNumber} data-compact={number.format(energyValue).length>6}>{number.format(energyValue)}</strong><small>{remainingMode?"kcal left":"kcal logged"}</small>
      </InsightRing>
      <div className={styles.energyCopy}>
        <small className={styles.energyCaption}><Flame size={15} />{uncertain ? "Partial energy estimate" : "Energy logged"}</small>
        <strong>{summary.count} {summary.count === 1 ? "meal" : "meals"} logged</strong>
        {hasTarget && <div className={styles.target}><small>Daily target</small><strong>{number.format(target)} kcal</strong></div>}
        {hasTarget && !uncertain && <div className={styles.targetRow}><strong>{summary.calories <= target
          ? `${number.format(rounded(target - summary.calories))} kcal to target`
          : `${number.format(rounded(summary.calories - target))} kcal above target`}</strong><span>{percent}% logged</span></div>}
        {hasTarget && !uncertain && <button type="button" className={styles.energyToggle} aria-pressed={remainingMode} onClick={()=>setShowRemaining(value=>!value)}>{remainingMode?"Show logged":"Show remaining"}</button>}
      </div>
    </div>
    {uncertain && <p className={styles.warning} role="note">{summary.incomplete_count} {summary.incomplete_count === 1 ? "meal has" : "meals have"} missing or unverified nutrition data. Totals may be incomplete.{hasTarget ? " Remaining calories cannot be estimated reliably." : ""}</p>}
    <div className={styles.composition}>
      <div className={styles.macroGraph}>
        <InsightRing segments={macroSegments} total={macroTotal}
          label={`Macro distribution by logged grams: ${macroData.slice(0,3).map(item=>item.label+" "+number.format(item.value)+" g").join(", ")}. Fibre ${number.format(summary.fibre)} g is included in carbohydrates and not counted again. Selected ${selectedMacro.label}: ${number.format(selectedMacro.value)} g.`}>
          <strong>{number.format(selectedMacro.value)}g</strong><small>{selectedMacro.label}</small>
        </InsightRing>
        <div className={styles.macroLegend}><strong>Macro mix</strong><small>By logged grams</small>
          {macroData.slice(0,3).map(item=><span key={item.key}><i style={{background:item.color}} />{item.label}<b>{macroTotal?Math.round(item.value/macroTotal*100):0}%</b></span>)}
          <span className={styles.fibreNote}><i style={{background:insightColors[3]}} />Fibre within carbs<b>{number.format(fibreArc)} g</b></span>
          {summary.fibre>fibreArc && <small>Fibre arc capped at recorded carbs.</small>}
        </div>
      </div>
      <div className={styles.macros}>{macroData.map(({key,label,value,color},index) => {
        const Icon = icons[index];
        return <motion.button whileTap={reduced ? undefined : {scale:.95}} key={key} type="button" aria-pressed={selected === key} onClick={() => setSelected(key)} style={{"--macro-color":color} as React.CSSProperties}>
          <Icon size={17} /><span>{label}</span><strong>{number.format(value)} <small>g</small></strong>
        </motion.button>;
      })}</div>
      <p className={styles.macroDetail} aria-live="polite"><span style={{background:selectedMacro.color}} />{selectedMacro.label}: {number.format(selectedMacro.value)} g in logged portions{selected === "fibre" ? " · highlighted within carbohydrate grams" : macroTotal ? ` · ${Math.round(selectedMacro.value / macroTotal * 100)}% of protein, carb and fat grams` : ""}</p>
    </div>
    <div className={styles.footer}>
      <p className="muted">{summary.count === 0 ? "No meals logged for this date." : `${summary.count} ${summary.count === 1 ? "meal" : "meals"} logged · estimated nutrition.`}</p>
      <div className={styles.actions}>
        {showTarget && onTarget && <button type="button" onClick={onTarget} className="text-button"><Target size={16} />{hasTarget ? "Edit calorie target" : "Set calorie target"}</button>}
        {showLog && <Link href="/recipes" className="button secondary"><Plus size={16} /> Log a meal</Link>}
      </div>
    </div>
    <p className="muted">Only confirmed meal logs count. Values are estimates, not dietary advice.</p>
  </div>;
}
