import { EASE } from "@/lib/motion-presets";
import { bezierAt } from "@/lib/motion-speed";
import { between } from "./canvas-view";
import type { PlayedPart } from "./playback";
import type { DesignBox, DesignView } from "./renderer";

export const MOVE_MS = 900;
export const HOLD_MS = 2400;
export const QUIET_MS = 3200;
const RECENT_MS = 1800;
const SOON_MS = 1500;
const FRESH_MS = 500;
const STILL_ALONG_MS = 8000;
const WORTH_MOVING = 1.6;
const MARGIN = 16;

export interface StageSize { width: number; height: number }

export interface Camera {
  box: DesignBox;
  from: DesignBox;
  movedAt: number;
}

export interface Scene {
  parts: readonly Pick<PlayedPart, "worker" | "screen" | "at">[];
  boxes: ReadonlyMap<string, DesignBox>;
  isOver: boolean;
  stage: StageSize;
}

export function around(boxes: Iterable<DesignBox>): DesignBox {
  const all = [...boxes];
  const x = Math.min(...all.map((box) => box.x)), y = Math.min(...all.map((box) => box.y));
  return { x, y, w: Math.max(...all.map((box) => box.x + box.w)) - x, h: Math.max(...all.map((box) => box.y + box.h)) - y };
}

const isSame = (a: DesignBox, b: DesignBox) => a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;

const zoomOn = (box: DesignBox, { width, height }: StageSize) => Math.min((width - 2 * MARGIN) / box.w, (height - 2 * MARGIN) / box.h);

export function viewOf(box: DesignBox, stage: StageSize): DesignView {
  const zoom = zoomOn(box, stage);
  return { x: box.x + box.w / 2 - stage.width / 2 / zoom, y: box.y + box.h / 2 - stage.height / 2 / zoom, zoom };
}

function isInView(box: DesignBox, view: DesignView, { width, height }: StageSize): boolean {
  return box.x >= view.x && box.y >= view.y && box.x + box.w <= view.x + width / view.zoom && box.y + box.h <= view.y + height / view.zoom;
}

export const cameraOn = (box: DesignBox, now: number): Camera => ({ box, from: box, movedAt: now });

export const isGliding = ({ box, from, movedAt }: Camera, now: number): boolean => box !== from && now - movedAt < MOVE_MS;

export const showsAll = (camera: Camera, boxes: ReadonlyMap<string, DesignBox>): boolean => boxes.size > 0 && isSame(camera.box, around(boxes.values()));

export function follow(camera: Camera, { parts, boxes, isOver, stage }: Scene, now: number): Camera {
  if (now - camera.movedAt < HOLD_MS) return camera;
  const goTo = (box: DesignBox): Camera => (isSame(box, camera.box) ? camera : { box, from: camera.box, movedAt: now });
  const started = parts.filter(({ screen }) => boxes.has(screen));
  const quietFor = now - Math.min(now, Math.max(-Infinity, ...started.map(({ at }) => at)));
  if (isOver || quietFor > QUIET_MS) return goTo(around(boxes.values()));
  if (quietFor > FRESH_MS) return camera;
  const close = started.filter(({ at }) => at > now - STILL_ALONG_MS && at < now + SOON_MS);
  const lastPlaces = new Map(close.map(({ worker, screen }) => [worker, screen]));
  const busy = new Set([...close.filter(({ at }) => at > now - RECENT_MS).map(({ screen }) => screen), ...lastPlaces.values()]);
  const want = around([...busy].map((screen) => boxes.get(screen)!));
  const isCloseEnough = zoomOn(want, stage) / zoomOn(camera.box, stage) < WORTH_MOVING;
  return isInView(want, viewOf(camera.box, stage), stage) && isCloseEnough ? camera : goTo(want);
}

export function viewAt(camera: Camera, stage: StageSize, now: number): DesignView {
  const to = viewOf(camera.box, stage);
  return isGliding(camera, now) ? between(viewOf(camera.from, stage), to, bezierAt(EASE.drawer, (now - camera.movedAt) / MOVE_MS)) : to;
}
