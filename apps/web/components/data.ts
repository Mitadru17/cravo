import type { Comparison } from "./comparison";

export const cities = ["Bengaluru", "Chennai", "Delhi", "Hyderabad", "Mumbai", "Pune"] as const;
export const diets = { omnivore: "Non-vegetarian", jain: "Jain", eggetarian: "Eggetarian", vegetarian: "Vegetarian", vegan: "Vegan" };
export const tools = { kettle: "Electric kettle", stove: "Stovetop", microwave: "Microwave", thermometer: "Food thermometer" };
export const goals = { balanced: "Eat more balanced meals", "high-protein": "Get more protein", "high-fibre": "Get more fibre" };
export const categories = ["Groceries", "Canteen", "Eating out", "Home cooking", "Delivery", "Other"] as const;

export type Tool = keyof typeof tools;
export type Diet = keyof typeof diets;
export type Goal = keyof typeof goals;
export type Category = typeof categories[number];
export type Nutrients = { calories: number; protein: number; carbs: number; fat: number; fibre: number };
export type Profile = {
  name: string; city: typeof cities[number]; diet: Diet; goal: Goal; minutes: number;
  exclusions: string[]; equipment: Tool[]; reminder: boolean; daily_calorie_target: number | null;
};
export type Viewer = { email: string; demo: boolean; profile: Profile | null };
export type Budget = {
  id: number; starts: string; ends: string; allocated: number; daily_limit: number | null;
  spent: number; spent_today: number; remaining: number; days: number; allowance: number; daily_left: number;
};
export type Budgets = { today: string; active: Budget | null; periods: Budget[] };
export type Expense = {
  id: number; budget_id: number; day: string; label: string; amount: number; category: Category;
};
export type Meal = {
  openMedia?: boolean; openCooking?: boolean; saved?: boolean; comparison?: Comparison;
  id: string; name: string; description: string; diet: Diet; minutes: number;
  equipment: Tool[]; instructions: string[]; tags: string[]; image: string | null; serving_grams: number;
  ingredients: { id: string; name: string; grams: number; allergens: string[]; known: boolean;
    cost: number | null; source: string | null; observed_on: string | null; image?: string | null; pantry?: number;
    nutrients?: Nutrients; nutrition_url?: string }[];
  nutrition: Nutrients; cost: number | null; pricing: "missing" | "stale" | "estimated";
  nutrition_complete?: boolean; image_credit?: ImageCredit | null;
  allergens: string[]; category?: "Super-budget" | "Balanced" | "Quick"; reason?: string;
  projected_balance?: number | null; substitution?: { id: string; name: string; cost: number } | null;
};
export type Result = {
  meals: Meal[]; cap: number | null; notice: string | null; unavailable: string[];
  rejected: Record<string, number>; city: string; explanation_source: "template" | "gemini" | "ollama" | "openrouter";
};
export type ImageCredit = {author:string; license:string; source:string; license_url:string};
export type History = {
  logs: { id: number; recipe_id: string; meal: string; servings: number; day: string; nutrition: Nutrients; nutrition_complete: boolean | null }[];
  daily: ({ day: string; count: number; incomplete_count: number } & Nutrients)[];
  last_checkin: string | null;
};
export type DashboardData = { budgets: Budgets; expenses: Expense[]; history: History };

const inr = new Intl.NumberFormat("en-IN", {
  style: "currency", currency: "INR", minimumFractionDigits: 0, maximumFractionDigits: 2,
});
export const cash = (paise: number) => inr.format(paise / 100);

export function dateLabel(date: string, options: Intl.DateTimeFormatOptions = { day: "numeric", month: "short" }) {
  return new Intl.DateTimeFormat("en-IN", { ...options, timeZone: "Asia/Kolkata" }).format(
    new Date(date.length === 10 ? date + "T12:00:00+05:30" : date),
  );
}

export function indiaToday() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(new Date());
  return ["year", "month", "day"].map((part) => parts.find(({ type }) => type === part)?.value).join("-");
}

export function monthDates(day: string) {
  const [year, month] = day.split("-").map(Number);
  return [day.slice(0, 8) + "01", day.slice(0, 8) + String(new Date(Date.UTC(year, month, 0)).getUTCDate())];
}

export function paise(value: FormDataEntryValue | null): number | null {
  const str = String(value ?? "").trim();
  if (!str) return null;
  if (!/^\d+(?:\.\d{1,2})?$/.test(str)) throw new Error("Enter a rupee amount with up to two decimal places.");
  const [rupees, fraction = ""] = str.split(".");
  const amount = Number(rupees) * 100 + Number(fraction.padEnd(2, "0"));
  if (!Number.isSafeInteger(amount)) throw new Error("Enter a smaller amount.");
  return amount;
}

export const values = (value: FormDataEntryValue | null) => String(value ?? "").split(",").map(x => x.trim()).filter(Boolean);

export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export async function api<T>(path: string, method = "GET", body?: unknown, signal?: AbortSignal): Promise<T> {
  const response = await fetch("/api/" + path, {
    method, credentials: "same-origin", cache: "no-store", signal,
    headers: body === undefined ? {} : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    const detail = typeof data.detail === "string" ? data.detail : Array.isArray(data.detail)
      ? data.detail.map((entry: { loc: string[]; msg: string }) =>
        entry.loc.slice(1).join(" ").replaceAll("_", " ") + " " + entry.msg.replace(/^Value error, /, "")).join(". ")
      : "Cravo couldn’t reach the service. Try again in a moment.";
    throw new ApiError(response.status, detail.trim());
  }
  return response.status === 204 ? undefined as T : response.json();
}
