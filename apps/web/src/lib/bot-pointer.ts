import { useSyncExternalStore } from "react";

export type PointerSurface = "desktop" | "browser";

/** Where a bot last pointed on its computer, in the desktop's own pixels (in its browser: the page's CSS pixels); `sequence` counts its actions, `at` is when. */
export interface BotPointer {
  x: number;
  y: number;
  phase: "move" | "click";
  sequence: number;
  at: number;
}

// kept out of the app store: a pointer moves on every action and only the live view draws it
const pointers = new Map<string, BotPointer>();
const listeners = new Set<() => void>();
let sequence = 0;

const keyOf = (botId: string, surface: PointerSurface) => `${surface}\n${botId}`;
const coordinate = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 16_384;

/** A `computer-pointer` frame from the server. */
export function publishBotPointer(frame: Record<string, unknown>): void {
  const { botId, x, y, phase, surface } = frame;
  if (typeof botId !== "string" || !coordinate(x) || !coordinate(y) || (phase !== "move" && phase !== "click")) return;
  pointers.set(keyOf(botId, surface === "browser" ? "browser" : "desktop"), { x, y, phase, sequence: ++sequence, at: Date.now() });
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function useBotPointer(botId: string, surface: PointerSurface): BotPointer | null {
  return useSyncExternalStore(subscribe, () => pointers.get(keyOf(botId, surface)) ?? null, () => null);
}
