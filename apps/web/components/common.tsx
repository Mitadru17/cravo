"use client";

import { allowedImage } from "./offline";

import { ArrowRight, CircleAlert, Leaf, X } from "lucide-react";
import Image from "next/image";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { cash, type ImageCredit, type Meal } from "./data";
import { foodPhoto, recipeIllustrationLabel } from "./food-photos";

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
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    dialog?.querySelector<HTMLElement>("[data-initial-focus]")?.focus();
    return () => { dialog?.close(); };
  }, []);
  return <dialog className={`modal ${wide ? "wide" : ""} ${variant}`} ref={ref} aria-labelledby={titleId}
    onKeyDown={(event) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      onClose();
    }}
    onCancel={(event) => { event.preventDefault(); event.stopPropagation(); onClose(); }}>
    <div className="modal-heading"><h2 id={titleId}>{title}</h2>
      <button type="button" className="icon-button" aria-label="Close dialog" onClick={onClose}><X size={22} /></button>
    </div>
    {children}
  </dialog>;
}

export function MealImage({ meal }: { meal: Meal }) {
  const [failed,setFailed]=useState<string|null>(null);
  const exact = !allowedImage(meal.image) || meal.image === failed ? null : meal.image;
  const fallback = exact ? null : foodPhoto(meal.name);
  const label = fallback?.label ?? recipeIllustrationLabel(exact);
  return <span className="meal-photo"><Image className="meal-image" src={exact ?? fallback!.src} alt="" width={480} height={350}
    sizes="(max-width: 600px) 45vw, 240px" onError={()=>setFailed(meal.image)} />
    {label && <small className="photo-reference" title={label}>{label}</small>}</span>;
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
