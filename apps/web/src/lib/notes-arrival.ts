import { useSyncExternalStore } from "react";

export type NotesVia = "downloads" | "drop" | "paste";

export const ARRIVAL_SHOWN_MS = 3_000;
/** A failure stays a little longer, so it can be read. */
export const ARRIVAL_FAILED_MS = 8_000;

export interface NotesArrival {
  via: NotesVia;
  botId: string | null;
  at: number;
  failed?: string;
}

let arrival: NotesArrival | null = null;
let work: { botId: string; label: string } | null = null;
let hideTimer: ReturnType<typeof setTimeout> | null = null;
const listeners = new Set<() => void>();
const changed = () => { for (const listener of Array.from(listeners)) listener(); };
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };

function hideAfter(ms: number) {
  if (hideTimer) clearTimeout(hideTimer);
  hideTimer = setTimeout(() => {
    hideTimer = null;
    arrival = null;
    changed();
  }, ms);
}

export function noteArrival(via: NotesVia, botId: string | null, now = Date.now()): void {
  arrival = { via, botId, at: now };
  hideAfter(ARRIVAL_SHOWN_MS);
  changed();
}

export function arrivalFailed(line: string, now = Date.now()): void {
  arrival = { via: arrival?.via ?? "paste", botId: arrival?.botId ?? null, at: now, failed: line };
  hideAfter(ARRIVAL_FAILED_MS);
  changed();
}

export function dismissArrival(): void {
  if (hideTimer) clearTimeout(hideTimer);
  hideTimer = null;
  if (!arrival) return;
  arrival = null;
  changed();
}

export const notesArrival = () => arrival;
export function useNotesArrival(): NotesArrival | null {
  return useSyncExternalStore(subscribe, notesArrival, () => null);
}

export function setNotesWork(botId: string, label: string | null): void {
  const next = label ? { botId, label } : null;
  if (!next && work?.botId !== botId) return;
  if (next && work && work.botId === next.botId && work.label === next.label) return;
  work = next;
  changed();
}

export const notesWork = () => work;
export function useNotesWork(botId: string | undefined): string | null {
  return useSyncExternalStore(subscribe, () => (botId && work?.botId === botId ? work.label : null), () => null);
}

export function resetNotesArrivalForTests(): void {
  dismissArrival();
  work = null;
}
