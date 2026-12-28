// Adapted from pingdotgg/t3code@00cdceb1 apps/web/src/browser/ServerBrowserSurface.tsx, MIT License, Copyright (c)
// 2026 T3 Tools Inc. (full text in third_party/t3-code/LICENSE); modified.
import type { PreviewStreamControl, PreviewStreamViewport } from "@/lib/browser-stream-client";

export interface PagePoint {
  readonly x: number;
  readonly y: number;
  readonly scale: number;
}

export const operable = (control: PreviewStreamControl | null): boolean =>
  control !== null && control.canOperate && control.controller !== "another-viewer";

export function letterbox(box: { width: number; height: number }, canvas: { width: number; height: number }) {
  const fit = Math.min(box.width / canvas.width, box.height / canvas.height);
  const width = canvas.width * fit;
  const height = canvas.height * fit;
  return { width, height, left: (box.width - width) / 2, top: (box.height - height) / 2 };
}

export function mapToPage(
  rect: { left: number; top: number; width: number; height: number },
  canvas: { width: number; height: number },
  viewport: PreviewStreamViewport,
  clientX: number,
  clientY: number,
  clamp: boolean,
): PagePoint | null {
  const shown = letterbox(rect, canvas);
  if (!(shown.width > 0 && shown.height > 0)) return null;
  const scale = viewport.width / shown.width;
  const x = (clientX - rect.left - shown.left) * scale;
  const y = (clientY - rect.top - shown.top) * (viewport.height / shown.height);
  const inside = x >= 0 && y >= 0 && x <= viewport.width && y <= viewport.height;
  if (!inside && !clamp) return null;
  return { x: Math.min(Math.max(x, 0), viewport.width), y: Math.min(Math.max(y, 0), viewport.height), scale };
}
