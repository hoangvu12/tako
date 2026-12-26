import { useSyncExternalStore } from "react";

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

const coordinate = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 16_384;

export function publishBotPointer(frame: Record<string, unknown>): void {
  const { botId, x, y, phase } = frame;
  if (typeof botId !== "string" || !coordinate(x) || !coordinate(y) || (phase !== "move" && phase !== "click")) return;
  pointers.set(botId, { x, y, phase, sequence: ++sequence, at: Date.now() });
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function useBotPointer(botId: string | undefined): BotPointer | null {
  return useSyncExternalStore(subscribe, () => (botId ? pointers.get(botId) ?? null : null), () => null);
}
