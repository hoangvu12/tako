import { useEffect, useSyncExternalStore } from "react";

type Availability = boolean | null;

const UNANSWERED_RETRY_MS = 5_000;
const NOT_DOWNLOADED_RETRY_MS = 30_000;

let current: Availability = null;
let asking: Promise<void> | null = null;
let place = 0;
let retry: ReturnType<typeof setTimeout> | undefined;
const watchers = new Set<() => void>();

function pageCanCall(): boolean {
  return typeof navigator !== "undefined"
    && typeof navigator.mediaDevices?.getUserMedia === "function"
    && typeof globalThis.AudioContext === "function";
}

async function placeAnswer(): Promise<boolean | "not-downloaded" | null> {
  try {
    const res = await fetch("/api/voice/local");
    if (!res.ok) return null;
    const { available, model }: { available: boolean; model: { phase: string } } = await res.json();
    return available && model.phase !== "ready" ? "not-downloaded" : available;
  } catch {
    return null;
  }
}

const askAgainIn = (ms: number) => {
  clearTimeout(retry);
  if (watchers.size > 0) retry = setTimeout(ask, ms);
};

function ask(): void {
  if (asking) return;
  if (!pageCanCall()) {
    current = false;
    return;
  }
  const askedOf = place;
  asking = placeAnswer().then((answer) => {
    if (askedOf !== place) return;
    asking = null;
    if (answer === null) return askAgainIn(UNANSWERED_RETRY_MS);
    if (answer === "not-downloaded") askAgainIn(NOT_DOWNLOADED_RETRY_MS);
    const known = answer === true;
    if (known === current) return;
    current = known;
    for (const fn of Array.from(watchers)) fn();
  });
}

/** Whether a voice call with the built-in voice can run here: null until the server has answered. */
export function useLocalVoiceCall(): Availability {
  useEffect(() => { if (current === null) ask(); }, []);
  return useSyncExternalStore(
    (fn) => {
      watchers.add(fn);
      return () => watchers.delete(fn);
    },
    () => current,
    () => current,
  );
}

export function localVoiceCallKnown(): Availability {
  return current;
}

/** The app now talks to another place (a phone switching computer or cloud): that place's answer is asked for afresh. */
export function forgetLocalVoiceCall(): void {
  place += 1;
  asking = null;
  clearTimeout(retry);
  const known = current !== null;
  current = null;
  if (known) for (const fn of Array.from(watchers)) fn();
  if (watchers.size > 0) ask();
}

/** The runtime turned out not to load here: calls go back to Take turns. */
export function markLocalVoiceUnavailable(): void {
  if (current === false) return;
  current = false;
  for (const fn of Array.from(watchers)) fn();
}
