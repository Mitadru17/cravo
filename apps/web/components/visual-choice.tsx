"use client";

import { allowedImage } from "./offline";

import { Check, type LucideIcon } from "lucide-react";
import Image from "next/image";

export type VisualOption = { value: string; label: string; icon?: LucideIcon; image?: string; detail?: string };

export function VisualChoice({ legend, name, options, selected, multiple = false, onChange }: {
  legend: string; name: string; options: VisualOption[]; selected: string | string[];
  multiple?: boolean; onChange?: (value: string) => void;
}) {
  return <fieldset className="visual-choice">
    <legend>{legend}</legend>
    <div className={`visual-options ${options.some(option => option.image) ? "visual-options-photo" : ""}`}>
      {options.map(({ value, label, icon: Icon, image, detail }) => {
        const checked = Array.isArray(selected) ? selected.includes(value) : selected === value;
        return <label key={value} className="visual-option">
          <input type={multiple ? "checkbox" : "radio"} name={name} value={value}
            aria-label={label}
            {...(onChange ? { checked, onChange: () => onChange(value) } : { defaultChecked: checked })} />
          <span className="visual-option-content">
            {allowedImage(image) ? <span className="visual-option-photo"><Image src={image} alt="" fill sizes="(max-width: 580px) 140px, 160px" unoptimized /></span>
              : Icon && <span className="visual-option-icon"><Icon size={21} strokeWidth={1.8} /></span>}
            <span className="visual-option-label">{label}{detail && <small>{detail}</small>}</span>
            <span className="visual-option-check" aria-hidden="true"><Check size={13} strokeWidth={3} /></span>
          </span>
        </label>;
      })}
    </div>
  </fieldset>;
}
