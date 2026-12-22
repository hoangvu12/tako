import { useSyncExternalStore } from "react";
import { borrowSidebarRoom } from "@/lib/sidebar-preferences";
import type { DesignCardPayload } from "../../../../../packages/shared/design/card";
import { glideColumns } from "../column-glide";
import { copyOf } from "../glide";
import { keepBox, releaseBox } from "../SideColumn";

export interface CanvasTarget {
  openedFromChatId: string;
  botId: string;
  designId: string;
  name: string;
  revision: number;
  screensToShowFirst: DesignCardPayload["screens"];
  returnFocusTo: HTMLElement | null;
}

export type OpenCanvas = { target: CanvasTarget; phase: "open" | "leaving"; oldLook?: HTMLElement };

let canvas: OpenCanvas | null = null;
const listeners = new Set<() => void>();

function set(next: OpenCanvas | null): void {
  canvas = next;
  for (const listener of listeners) listener();
}

const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
const current = () => canvas;

export function useOpenCanvas(): OpenCanvas | null {
  return useSyncExternalStore(subscribe, current, current);
}

const column = () => document.querySelector<HTMLElement>("[data-canvas-column]");

function lookNow(): HTMLElement | undefined {
  const shown = column()?.querySelector<HTMLElement>("[data-design-canvas]");
  if (!shown) return undefined;
  const look = copyOf(shown);
  look.querySelector("[data-canvas-bar]")?.remove();
  return look;
}

export function forgetOldLook(): void {
  if (canvas?.oldLook) set({ ...canvas, oldLook: undefined });
}

export function openCanvas(target: CanvasTarget): void {
  const oldLook = canvas && canvas.target.designId !== target.designId ? lookNow() : undefined;
  glideColumns(() => {
    set({ target, phase: "open", oldLook });
    borrowSidebarRoom(true);
    releaseBox(column());
  }, { turnsSidebar: true });
}

export function closeCanvas(): void {
  if (canvas?.phase !== "open") return;
  const { target } = canvas;
  const held = column()?.contains(document.activeElement);
  glideColumns(() => {
    keepBox(column());
    set({ target, phase: "leaving" });
    borrowSidebarRoom(false);
  }, { turnsSidebar: true, onceAllRest: () => { if (canvas?.phase === "leaving") set(null); } });
  if (held) target.returnFocusTo?.focus({ preventScroll: true });
}
