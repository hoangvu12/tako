export type PointerSurface = "desktop" | "browser" | `screen ${string}`;

export const screenSurface = (deviceId: string, display: string): PointerSurface => `screen ${deviceId} ${display}`;

const PHASES = ["move", "click", "drag"] as const;

export interface BotPointer {
  x: number;
  y: number;
  phase: (typeof PHASES)[number];
  at: number;
}

const pointers = new Map<string, BotPointer>();
const listeners = new Map<string, Set<(pointer: BotPointer) => void>>();

const keyOf = (botId: string, surface: PointerSurface) => `${surface}\n${botId}`;
function surfaceOf({ surface, screen }: Record<string, unknown>): PointerSurface {
  const { deviceId, display } = (screen ?? {}) as { deviceId?: unknown; display?: unknown };
  if (typeof deviceId === "string" && typeof display === "string") return screenSurface(deviceId, display);
  return surface === "browser" ? "browser" : "desktop";
}
const coordinate = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 16_384;

export function publishBotPointer(frame: Record<string, unknown>): void {
  const { botId, x, y } = frame;
  const phase = PHASES.find((one) => one === frame.phase);
  if (typeof botId !== "string" || !coordinate(x) || !coordinate(y) || !phase) return;
  const key = keyOf(botId, surfaceOf(frame));
  const pointer = { x, y, phase, at: Date.now() };
  pointers.set(key, pointer);
  for (const listener of listeners.get(key) ?? []) listener(pointer);
}

export const lastBotPointer = (botId: string, surface: PointerSurface): BotPointer | undefined => pointers.get(keyOf(botId, surface));

export function onBotPointer(botId: string, surface: PointerSurface, listener: (pointer: BotPointer) => void): () => void {
  const key = keyOf(botId, surface);
  const hearing = listeners.get(key) ?? new Set();
  listeners.set(key, hearing.add(listener));
  return () => { hearing.delete(listener); };
}
