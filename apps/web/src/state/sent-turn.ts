import { useSyncExternalStore } from "react";

import { listenTo } from "./live-reply";

export interface SentTurn {
  sendId: string;
  at: number;
  phase: "sending" | "running";
}

const sent = new Map<string, SentTurn>();
const listeners = new Map<string, Set<() => void>>();
const giveUps = new Map<string, ReturnType<typeof setTimeout>>();
export const SENT_TURN_GIVE_UP_MS = 4_000;

function changed(threadId: string): void {
  for (const listener of Array.from(listeners.get(threadId) ?? [])) listener();
}

function dropTimer(threadId: string): void {
  const timer = giveUps.get(threadId);
  if (timer) clearTimeout(timer);
  giveUps.delete(threadId);
}

export function noteSentTurn(threadId: string, sendId: string): void {
  dropTimer(threadId);
  sent.set(threadId, { sendId, at: Date.now(), phase: "sending" });
  changed(threadId);
}

export function dropSentTurn(threadId: string, sendId?: string): void {
  const current = sent.get(threadId);
  if (!current || (sendId !== undefined && current.sendId !== sendId)) return;
  dropTimer(threadId);
  sent.delete(threadId);
  changed(threadId);
}

export function sentTurnAccepted(threadId: string, sendId: string): void {
  const current = sent.get(threadId);
  if (!current || current.sendId !== sendId || current.phase !== "sending") return;
  dropTimer(threadId);
  const timer = setTimeout(() => {
    giveUps.delete(threadId);
    if (sent.get(threadId)?.sendId === sendId && sent.get(threadId)?.phase === "sending") dropSentTurn(threadId, sendId);
  }, SENT_TURN_GIVE_UP_MS);
  giveUps.set(threadId, timer);
}

export function followSentTurn(threadId: string, busy: boolean): void {
  const current = sent.get(threadId);
  if (!current) return;
  if (busy && current.phase === "sending") {
    dropTimer(threadId);
    sent.set(threadId, { ...current, phase: "running" });
    changed(threadId);
  } else if (!busy && current.phase === "running") {
    dropSentTurn(threadId);
  }
}

export function sentTurn(threadId: string | null | undefined): SentTurn | null {
  return (threadId && sent.get(threadId)) || null;
}

export function useSentTurn(threadId: string | null | undefined): SentTurn | null {
  return useSyncExternalStore(
    (listener) => listenTo(listeners, threadId, listener),
    () => sentTurn(threadId),
    () => sentTurn(threadId),
  );
}

export function followSendReceipt(sent: { body: unknown } | { arrived: true }, threadId: string, sendId: string): void {
  const body = "body" in sent && sent.body && typeof sent.body === "object"
    ? sent.body as { message?: { steered?: unknown }; queued?: unknown; steered?: unknown } : null;
  if (body && (body.queued === true || body.steered === true || body.message?.steered === true)) {
    dropSentTurn(threadId, sendId);
    return;
  }
  sentTurnAccepted(threadId, sendId);
}
