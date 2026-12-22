import { useSyncExternalStore } from "react";
import { borrowSidebarRoom } from "@/lib/sidebar-preferences";
import type { DesignCardPayload } from "../../../../../packages/shared/design/card";
import { glideColumns } from "../column-glide";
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

export type OpenCanvas = { target: CanvasTarget; phase: "open" | "leaving" };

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

export function openCanvas(target: CanvasTarget): void {
  glideColumns(() => {
    set({ target, phase: "open" });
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
