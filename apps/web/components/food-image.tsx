"use client";

import { allowedImage } from "./offline";

import Image from "next/image";
import { useState } from "react";
import { foodPhoto, recipeIllustrationLabel } from "./food-photos";

export function FoodImage({ food, ingredient = false }: {
  food: { name: string; image?: string | null; category?: string | null }; ingredient?: boolean;
}) {
  const [failed, setFailed] = useState<string | null>(null);
  const exact = allowedImage(food.image) && failed !== food.image ? food.image : null;
  const fallback = exact ? null : foodPhoto(food.name,food.category,ingredient);
  const src = exact ?? fallback!.src;
  const label = fallback?.label ?? recipeIllustrationLabel(exact);
  return <span className={"food-visual" + (ingredient ? " food-visual-ingredient" : "")}>
    <Image src={src} alt="" fill
      sizes={ingredient ? "(max-width: 580px) 45vw, 180px" : "(max-width: 580px) 94vw, (max-width: 960px) 43vw, 320px"}
      unoptimized={!!exact?.startsWith("https://")} referrerPolicy="no-referrer"
      onError={() => {if (exact) setFailed(exact);}} />
    {label && <small className="photo-reference" title={label}>{label}</small>}
  </span>;
}

