const UNATTACHED_VIEWPORT = { width: 1280, height: 800 } as const;
const VIEWPORT_LIMITS = { minWidth: 100, minHeight: 100, maxWidth: 3840, maxHeight: 2160 } as const;

const DESKTOP_WIDTH = UNATTACHED_VIEWPORT.width;
const MAX_FILL_RATIO = 2;

export function fillPage(panel: { width: number; height: number }): { width: number; height: number } {
  const width = Math.max(Math.round(panel.width), DESKTOP_WIDTH);
  return { width, height: Math.min(Math.round(panel.height * width / panel.width), MAX_FILL_RATIO * width) };
}

export function requestedSize(width: unknown, height: unknown): { width: number; height: number } | null {
  const finite = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : 0);
  const w = Math.min(Math.round(finite(width)), VIEWPORT_LIMITS.maxWidth);
  const h = Math.min(Math.round(finite(height)), VIEWPORT_LIMITS.maxHeight);
  return w >= VIEWPORT_LIMITS.minWidth && h >= VIEWPORT_LIMITS.minHeight ? { width: w, height: h } : null;
}
