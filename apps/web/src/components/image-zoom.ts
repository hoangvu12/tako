import { clampPan, panLimit, type Point, type Size } from "@/mobile/viewers/image-gesture";

export const ZOOM_STEPS = [0.1, 0.25, 0.33, 0.5, 0.67, 0.75, 1, 1.25, 1.5, 2, 3, 4, 6, 8, 12, 16] as const;
const MIN_ZOOM = ZOOM_STEPS[0];
const MAX_ZOOM = ZOOM_STEPS[ZOOM_STEPS.length - 1];

export interface View { scale: number; centreOffset: Point }

export function fitScale(natural: Size, box: Size): number {
  if (natural.w <= 0 || natural.h <= 0 || box.w <= 0 || box.h <= 0) return 1;
  return Math.min(box.w / natural.w, box.h / natural.h, 1);
}

export function clampView(view: View, natural: Size, stage: Size): View {
  return { scale: view.scale, centreOffset: clampPan(view.centreOffset, panLimit(natural, stage, view.scale)) };
}

export function zoomAbout(view: View, scale: number, anchorFromCentre: Point, natural: Size, stage: Size, fit: number): View {
  const next = Math.min(MAX_ZOOM, Math.max(Math.min(MIN_ZOOM, fit), scale));
  const ratio = next / view.scale;
  return clampView({ scale: next, centreOffset: { x: anchorFromCentre.x - (anchorFromCentre.x - view.centreOffset.x) * ratio, y: anchorFromCentre.y - (anchorFromCentre.y - view.centreOffset.y) * ratio } }, natural, stage);
}

export function zoomStep(scale: number, direction: -1 | 1): number {
  if (direction > 0) return ZOOM_STEPS.find((step) => step > scale * 1.001) ?? scale;
  return [...ZOOM_STEPS].reverse().find((step) => step < scale / 1.001) ?? scale;
}

export function pannable(view: View, natural: Size, stage: Size): boolean {
  const limit = panLimit(natural, stage, view.scale);
  return limit.x > 0 || limit.y > 0;
}

/** Chromium reports a trackpad pinch as a wheel event with `ctrlKey` set. */
export function wheelGesture(event: Pick<WheelEvent, "deltaX" | "deltaY" | "deltaMode" | "ctrlKey" | "metaKey">): { zoom: number } | { pan: Point } {
  const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 400 : 1;
  if (event.ctrlKey || event.metaKey) return { zoom: Math.exp(-event.deltaY * unit * 0.01) };
  return { pan: { x: -event.deltaX * unit, y: -event.deltaY * unit } };
}
