import { savedHere } from "@/lib/saved";

/** The phone's text size: the phone's own setting, or one picked in the app. */
export type TextSize = "system" | "small" | "default" | "large" | "larger";
export const TEXT_SIZES: readonly TextSize[] = ["system", "small", "default", "large", "larger"];
/** Android's web view scales its text by the phone's own setting itself, so that choice adds no zoom. */
const SCALE: Record<TextSize, number> = { system: 1, small: 0.88, default: 1, large: 1.12, larger: 1.25 };
const KEY = "tako.mobile.textSize";
const listeners = new Set<() => void>();

export function readTextSize(): TextSize {
  try {
    const value = savedHere().getItem(KEY);
    return TEXT_SIZES.includes(value as TextSize) ? value as TextSize : "system";
  } catch {
    return "system";
  }
}

export function setTextSize(size: TextSize): void {
  try { savedHere().setItem(KEY, size); } catch {}
  for (const listener of listeners) listener();
}

export function subscribeTextSize(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

function zoomPage(percent: number): void {
  document.documentElement.style.setProperty("-webkit-text-size-adjust", `${percent}%`);
}

/** Sets the page's text zoom to the size picked in Settings, now and whenever it changes. Returns the stop. */
export function followTextSize(zoom: (percent: number) => void = zoomPage): () => void {
  let applied: number | null = null;
  const apply = () => {
    const percent = Math.round(SCALE[readTextSize()] * 100);
    if (percent === applied) return;
    applied = percent;
    zoom(percent);
    window.dispatchEvent(new Event("tako:text-scale"));
  };
  apply();
  return subscribeTextSize(apply);
}
