// Statically inlined in the local offline build. Never infer offline mode from
// navigator.onLine (localhost may be online even without internet).
export const OFFLINE = process.env.NEXT_PUBLIC_CRAVO_OFFLINE === "1";

export function allowedImage(value?: string | null): value is string {
  if (!value) return false;
  if (!OFFLINE) return true;
  return (value.startsWith("/") && !value.startsWith("//")) || value.startsWith("blob:") || value.startsWith("data:image/");
}
