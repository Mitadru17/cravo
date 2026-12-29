import Link from "next/link";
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

export function NutritionSummary({ summary, target, showTarget = true }: {
  summary: Summary; target?: number | null; showTarget?: boolean;
}) {
  const hasTarget = showTarget && target != null && target > 0;
  const uncertain = summary.incomplete_count > 0;
  const percent = hasTarget ? Math.round(summary.calories / target * 100) : null;
  return <div className={styles.summary}>
    <div className={styles.energyRow}>
      <div>
        <small>{uncertain ? "Partial energy estimate" : "Energy logged"}</small>
        <div className={styles.energy}><strong>{number.format(summary.calories)}</strong> <span>kcal</span></div>
      </div>
      {hasTarget && <div className={styles.target}>
        <small>Daily target</small><strong>{number.format(target)} kcal</strong>
      </div>}
    </div>
    {hasTarget && !uncertain && <>
      <div className="meter-track" role="progressbar" aria-label="Daily calorie target progress"
        aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, percent!)}
        aria-valuetext={`${number.format(summary.calories)} of ${number.format(target)} kcal logged (${percent}%)`}>
        <span style={{ width: Math.min(100, percent!) + "%" }} />
      </div>
      <div className={styles.targetRow}><strong>{summary.calories <= target
        ? `${number.format(rounded(target - summary.calories))} kcal to target`
        : `${number.format(rounded(summary.calories - target))} kcal above target`}</strong>
        <span>{percent}% logged</span></div>
    </>}
    {uncertain && <p className={styles.warning} role="note">{summary.incomplete_count} {summary.incomplete_count === 1 ? "meal has" : "meals have"} missing or unverified nutrition data. Totals may be incomplete.{hasTarget ? " Remaining calories cannot be estimated reliably." : ""}</p>}
    <dl className={styles.macros}>
      {macros.map(([key, label]) => <div key={key}><dt>{label}</dt><dd>{number.format(summary[key])} <span>g</span></dd></div>)}
    </dl>
    <div className={styles.footer}>
      <p className="muted">{summary.count === 0 ? "No meals logged for this date." : `${summary.count} ${summary.count === 1 ? "meal" : "meals"} logged · estimated nutrition.`}</p>
      {showTarget && <Link href="/settings" className="text-button">{hasTarget ? "Edit calorie target" : "Set calorie target"}</Link>}
    </div>
    <p className="muted">Only confirmed meal logs count. Values are estimates, not dietary advice.</p>
  </div>;
}
