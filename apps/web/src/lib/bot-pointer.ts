import { useSyncExternalStore } from "react";

export type PointerSurface = "desktop" | "browser" | `screen ${string}`;

export const screenSurface = (deviceId: string, display: string): PointerSurface => `screen ${deviceId} ${display}`;

export interface BotPointer {
  x: number;
  y: number;
  phase: "move" | "click";
  sequence: number;
  at: number;
}

const pointers = new Map<string, BotPointer>();
const listeners = new Set<() => void>();
let sequence = 0;

const keyOf = (botId: string, surface: PointerSurface) => `${surface}\n${botId}`;
function surfaceOf({ surface, screen }: Record<string, unknown>): PointerSurface {
  const { deviceId, display } = (screen ?? {}) as { deviceId?: unknown; display?: unknown };
  if (typeof deviceId === "string" && typeof display === "string") return screenSurface(deviceId, display);
  return surface === "browser" ? "browser" : "desktop";
}
const coordinate = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 16_384;

export function publishBotPointer(frame: Record<string, unknown>): void {
  const { botId, x, y, phase } = frame;
  if (typeof botId !== "string" || !coordinate(x) || !coordinate(y) || (phase !== "move" && phase !== "click")) return;
  pointers.set(keyOf(botId, surfaceOf(frame)), { x, y, phase, sequence: ++sequence, at: Date.now() });
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function useBotPointer(botId: string, surface: PointerSurface): BotPointer | null {
  return useSyncExternalStore(subscribe, () => pointers.get(keyOf(botId, surface)) ?? null, () => null);
}
