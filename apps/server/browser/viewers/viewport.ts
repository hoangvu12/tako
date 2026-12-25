// The page a bot's browser shows its viewers: the size their panel gives it within the screen.

const UNATTACHED_VIEWPORT = { width: 1280, height: 800 } as const;
const VIEWPORT_LIMITS = { minWidth: 100, minHeight: 100, maxWidth: 3840, maxHeight: 2160 } as const;

/** The standard page's width: a filled panel never makes the page narrower, so sites keep the desktop layout the bot knows. */
const DESKTOP_WIDTH = UNATTACHED_VIEWPORT.width;
/** A filled page is at most this many times as tall as it is wide; a panel taller than that shows bands above and below it. */
const MAX_FILL_RATIO = 2;

/** The page that fills a panel of `panel` CSS pixels when the viewer scales it to the panel: the panel's shape, at least a desktop wide. */
export function fillPage(panel: { width: number; height: number }): { width: number; height: number } {
  const width = Math.max(Math.round(panel.width), DESKTOP_WIDTH);
  return { width, height: Math.min(Math.round(panel.height * width / panel.width), MAX_FILL_RATIO * width) };
}

/** A viewer's panel size, or null when it is out of range (a collapsed panel, say) and the page keeps its size. */
export function requestedSize(width: unknown, height: unknown): { width: number; height: number } | null {
  const finite = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : 0);
  const w = Math.min(Math.round(finite(width)), VIEWPORT_LIMITS.maxWidth);
  const h = Math.min(Math.round(finite(height)), VIEWPORT_LIMITS.maxHeight);
  return w >= VIEWPORT_LIMITS.minWidth && h >= VIEWPORT_LIMITS.minHeight ? { width: w, height: h } : null;
}
