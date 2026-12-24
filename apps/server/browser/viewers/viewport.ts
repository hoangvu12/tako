// The page a bot's browser shows its viewers: the size their panel gives it within the screen.
import { fitPage } from "../chrome/flags.ts";

export const UNATTACHED_VIEWPORT = { width: 1280, height: 800 } as const;
export const VIEWPORT_LIMITS = { minWidth: 100, minHeight: 100, maxWidth: 3840, maxHeight: 2160 } as const;

/** The standard page's width: a filled panel never makes the page narrower, so sites keep the desktop layout the bot knows. */
export const DESKTOP_WIDTH = UNATTACHED_VIEWPORT.width;
/** A filled page is at most this many times as tall as it is wide; a panel taller than that shows bands above and below it. */
export const MAX_FILL_RATIO = 2;

/** The page that fills a panel of `panel` CSS pixels when the viewer scales it to the panel: the panel's shape, at least a desktop wide. */
export function fillPage(panel: { width: number; height: number }): { width: number; height: number } {
  const width = Math.max(Math.round(panel.width), DESKTOP_WIDTH);
  return { width, height: Math.min(Math.round(panel.height * width / panel.width), MAX_FILL_RATIO * width) };
}

export const fitsScreen = (size: { width: number; height: number }, limit: { width: number; height: number } | null) =>
  !limit || (size.width <= limit.width && size.height <= limit.height);

/** A viewer's panel size, or null when it is out of range (a collapsed panel, say) and the page keeps its size. */
export function requestedSize(width: unknown, height: unknown): { width: number; height: number } | null {
  const finite = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : 0);
  const w = Math.min(Math.round(finite(width)), VIEWPORT_LIMITS.maxWidth);
  const h = Math.min(Math.round(finite(height)), VIEWPORT_LIMITS.maxHeight);
  return w >= VIEWPORT_LIMITS.minWidth && h >= VIEWPORT_LIMITS.minHeight ? { width: w, height: h } : null;
}

/**
 * The CSS size of the page, `requested` being the panel size of the viewer that asked last, within `limit`, the largest page
 * the screen fits: with nobody watching, the standard size fitted to the screen; a panel gets its own shape at a desktop's
 * width, which the viewer scales to fill it, shown smaller by a window held to its screen while that keeps it as wide as
 * the standard page, and emulated otherwise.
 */
export function viewportFor(requested: { width: number; height: number } | null, limit: { width: number; height: number } | null = null): { width: number; height: number } {
  const standard = fitPage({ ...UNATTACHED_VIEWPORT }, limit);
  if (!requested) return standard;
  const page = fillPage(requested);
  const fitted = fitPage(page, limit);
  return fitted.width >= standard.width ? fitted : page;
}
