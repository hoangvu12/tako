import { flushSync } from "react-dom";
import { motionReduced } from "@/lib/ghost-exit";
import { chatPart } from "./chat-glide";
import { Glide, type GlidePart } from "./glide";

export const SIDE_COLUMN = "data-side-column";

let sidebarPart: (() => GlidePart | null) | null = null;
let running: { glide: Glide; sidebar: boolean } | null = null;
const resting = new Set<() => void>();

export function joinColumnGlide(part: () => GlidePart | null): () => void {
  sidebarPart = part;
  return () => { if (sidebarPart === part) sidebarPart = null; };
}

function sideColumnsPart(): GlidePart {
  const columns = () => [...document.querySelectorAll(`[${SIDE_COLUMN}]`)];
  const before = new Map(columns().map((column) => [column, column.getBoundingClientRect().left]));
  return {
    afterCommit(glide) {
      for (const column of columns()) {
        const box = column.getBoundingClientRect();
        const dx = (before.get(column) ?? window.innerWidth) - box.left;
        if (box.width && Math.abs(dx) > 0.5) glide.play(column, [{ transform: `translateX(${dx}px)` }, { transform: "none" }]);
      }
    },
  };
}

function endRunning(): void {
  running?.glide.end();
  running = null;
}

function rest(): void {
  const waiting = [...resting];
  resting.clear();
  for (const done of waiting) done();
}

export function glideColumns(commit: () => void, { turnsSidebar = false, onceAllRest }: { turnsSidebar?: boolean; onceAllRest?: () => void } = {}): void {
  if (onceAllRest) resting.add(onceAllRest);
  if (motionReduced() || typeof document.documentElement.animate !== "function") {
    endRunning();
    commit();
    rest();
    return;
  }
  const withSidebar = turnsSidebar || Boolean(running?.sidebar);
  const parts = [withSidebar ? sidebarPart?.() : null, sideColumnsPart(), chatPart()].filter((part) => part != null);
  endRunning();
  const glide = new Glide();
  running = { glide, sidebar: withSidebar };
  for (const part of parts) part.beforeCommit?.(glide);
  flushSync(commit);
  for (const part of parts) part.afterCommit(glide);
  void glide.rested().then(() => {
    if (running?.glide !== glide) return;
    endRunning();
    rest();
  }, () => undefined);
}
