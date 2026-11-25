"use client";

import { ArrowRight, CircleAlert, Leaf, Utensils, X } from "lucide-react";
import Image from "next/image";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { cash, type ImageCredit, type Meal } from "./data";

export function Alert({ children }: { children: ReactNode }) {
  return <div className="alert" role="alert"><CircleAlert size={18} /> <span>{children}</span></div>;
}

export function Blank({ title, children }: { title: string; children?: ReactNode }) {
  return <div className="blank"><Leaf size={24} /><h3>{title}</h3>{children && <p>{children}</p>}</div>;
}

export function AsyncForm({ action, children, className = "" }: {
  action: (form: FormData) => Promise<void>;
  children: (busy: boolean) => ReactNode;
  className?: string;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const pending = useRef(false);
  return <form className={"form " + className} aria-busy={busy} onSubmit={async (event) => {
    event.preventDefault();
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      await action(new FormData(event.currentTarget));
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Something went wrong. Try again.");
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }}>
    {children(busy)}
    {error && <Alert>{error}</Alert>}
  </form>;
}

export function Modal({ title, onClose, children, wide, variant = "" }: {
  title: string; onClose: () => void; children: ReactNode; wide?: boolean; variant?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => { dialog?.close(); };
  }, []);
  return <dialog className={`modal ${wide ? "wide" : ""} ${variant}`} ref={ref} aria-labelledby="modal-title"
    onCancel={(event) => { event.preventDefault(); onClose(); }}>
    <div className="modal-heading"><h2 id="modal-title">{title}</h2>
      <button type="button" className="icon-button" aria-label="Close dialog" onClick={onClose}><X size={22} /></button>
    </div>
    {children}
  </dialog>;
}

export function MealImage({ meal }: { meal: Meal }) {
  const [failed,setFailed]=useState<string|null>(null);
  if (!meal.image || meal.image === failed) return <div className="meal-mark" aria-hidden="true"><Utensils size={19} /></div>;
  return <Image className="meal-image" src={meal.image} alt="" width={480} height={350}
    sizes="(max-width: 600px) 45vw, 240px" onError={()=>setFailed(meal.image)} />;
}

export function PhotoCredit({ credit }: {credit?:ImageCredit|null}) {
  if (!credit) return null;
  return <small className="muted"><a href={credit.source} target="_blank" rel="noreferrer">Photo by {credit.author}</a> · <a href={credit.license_url} target="_blank" rel="noreferrer">{credit.license}</a> · resized</small>;
}

export function MealList({ meals, onMeal }: { meals: Meal[]; onMeal: (meal: Meal) => void }) {
  return <div className="meal-list">{meals.map(meal => <button type="button" className="meal-row" key={meal.id}
    onClick={() => onMeal(meal)} aria-label={"View " + meal.name}>
    <MealImage meal={meal} />
    <span className="meal-row-copy"><strong>{meal.name}</strong>
      <small>{meal.minutes} min · {meal.equipment.length ? meal.equipment.join(", ") : "No cook"}</small></span>
    <span className="meal-row-price">{meal.cost === null ? "—" : cash(meal.cost)}{meal.pricing === "stale" && <small className="price-source">Outdated</small>}</span><ArrowRight size={17} />
  </button>)}</div>;
}
