export type IngredientChoice = { id: string; name: string };
export type Pantry = IngredientChoice & { grams: number; expires_on: string | null; expired: boolean };
export type Context = {
  area: string; pincode: string; preference: "balanced" | "low-cost" | "convenience"; timezone: string;
  quiet_start: string; quiet_end: string; notifications: boolean;
};
export type Watch = {id: string; title: string; channel: string; origin: string};
export type ExternalRecipe = {
  id: string; name: string; cuisine: string; category: string; image: string | null;
  source: string; url: string; video: string | null; ingredients: {name: string; measure: string}[]; instructions: string;
};
export type Saved = { key: string; name: string };
export type Notice = { key: string; title: string; path: string; occurred_at: string; read: boolean };
export type Reminder = {
  id: number; label: string; category: string; enabled: boolean; time: string; snooze_until: string | null;
};
export type Action = {type:"navigate"; path:string; label:string; query:Record<string,string>} |
  {type:"expense"; label:string; amount:number | null};
export const channels = {
  local: "Local shop or market", groceries: "Online groceries", delivery: "Food delivery", nearby: "Nearby ready meal",
};
export type Channel = keyof typeof channels;
export type Quote = {
  id: number; title: string; vendor: string; channel: Channel; price: number; fees: number | null;
  quantity: number; observed_at: string; city: string; area: string; pincode: string; fresh: boolean;
};
export const navPaths = new Set(["/today", "/budget", "/history", "/pantry", "/settings", "/check-in",
  "/reminders", "/plan", "/compare", "/recipes"]);
