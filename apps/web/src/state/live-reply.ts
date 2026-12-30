import { useSyncExternalStore } from "react";

import type { RuntimeEvent } from "../../../../packages/shared/runtime-events";
import { redactSecretsInText } from "../../../../packages/shared/redact";

export interface LiveReply {
  text: string;
  startedAt: number;
  cut?: boolean;
}

const MAX_THREADS = 200;
const MAX_REMEMBERED_REPLIES = 200;
export const LIVE_REPLY_ORPHAN_MS = 1_500;

const replies = new Map<string, LiveReply>();
const listeners = new Map<string, Set<() => void>>();
const orphanTimers = new Map<string, ReturnType<typeof setTimeout>>();
const streamed = new Set<string>();
const missed = new Set<string>();

const anyListeners = new Set<() => void>();

function notify(threadId: string): void {
  tellTogether(listeners.get(threadId));
  tellTogether(anyListeners);
}

export function onAnyLiveReply(listener: () => void): () => void {
  anyListeners.add(listener);
  return () => { anyListeners.delete(listener); };
}

function cancelOrphan(threadId: string): void {
  const timer = orphanTimers.get(threadId);
  if (timer) clearTimeout(timer);
  orphanTimers.delete(threadId);
}

function clear(threadId: string): void {
  cancelOrphan(threadId);
  if (!replies.delete(threadId)) return;
  notify(threadId);
}

export function noteReplyEvent(event: RuntimeEvent, now = Date.now()): void {
  const { threadId } = event;
  switch (event.type) {
    case "content.delta": {
      if (event.streamKind !== "assistant_text" || !event.delta) return;
      const current = replies.get(threadId);
      if (current?.cut) return;
      cancelOrphan(threadId);
      replies.delete(threadId);
      replies.set(threadId, { text: (current?.text ?? "") + event.delta, startedAt: current?.startedAt ?? now });
      if (replies.size > MAX_THREADS) {
        const oldest = replies.keys().next().value!;
        replies.delete(oldest);
        notify(oldest);
      }
      notify(threadId);
      return;
    }
    case "turn.started":
      clear(threadId);
      return;
    case "turn.completed":
    case "cap.exhausted":
    case "session.exited":
      if (!replies.has(threadId)) return;
      cancelOrphan(threadId);
      orphanTimers.set(threadId, setTimeout(() => clear(threadId), LIVE_REPLY_ORPHAN_MS));
      return;
    default:
  }
}

export function cutLiveReply(threadId: string, now = Date.now()): void {
  const current = replies.get(threadId);
  if (current?.cut) return;
  replies.set(threadId, { text: current?.text ?? "", startedAt: current?.startedAt ?? now, cut: true });
  notify(threadId);
}

function remember(ids: Set<string>, id: string): void {
  ids.add(id);
  for (const oldest of ids) {
    if (ids.size <= MAX_REMEMBERED_REPLIES) return;
    ids.delete(oldest);
  }
}

export function noteReplyLanded(threadId: string, messageId: string): void {
  if (replies.get(threadId)?.cut) {
    if (replies.get(threadId)!.text) streamed.add(messageId);
    return;
  }
  if (replies.get(threadId)?.text) {
    remember(streamed, messageId);
  }
  clear(threadId);
}

export function noteReplyMissed(messageId: string): void {
  remember(missed, messageId);
}

export function missedReply(messageId: string): boolean {
  return missed.has(messageId);
}

export function replacedLiveReply(messageId: string): boolean {
  return streamed.has(messageId);
}

export function liveReply(threadId: string | null | undefined): LiveReply | null {
  return (threadId && replies.get(threadId)) || null;
}

const toTell = new Set<() => void>();
const nextTask = new MessageChannel();
nextTask.port1.onmessage = tellWaiting;

export function tellWaiting(): boolean {
  const told = Array.from(toTell);
  toTell.clear();
  for (const listener of told) listener();
  return told.length > 0;
}

export function tellTogether(some: Iterable<() => void> = []): void {
  const waiting = toTell.size > 0;
  for (const listener of some) toTell.add(listener);
  if (!waiting && toTell.size > 0) nextTask.port2.postMessage(null);
}

export function listenTo(listeners: Map<string, Set<() => void>>, threadId: string | null | undefined, listener: () => void): () => void {
  if (!threadId) return () => {};
  let set = listeners.get(threadId);
  if (!set) listeners.set(threadId, (set = new Set()));
  set.add(listener);
  return () => {
    set.delete(listener);
    if (set.size === 0) listeners.delete(threadId);
  };
}

const liveActive = (threadId: string | null | undefined) => {
  const reply = liveReply(threadId);
  return Boolean(reply?.text && !reply.cut);
};

export function useLiveReplyActive(threadId: string | null | undefined): boolean {
  return useSyncExternalStore(
    (listener) => listenTo(listeners, threadId, listener),
    () => liveActive(threadId),
    () => liveActive(threadId),
  );
}

/** Security: text shaped like a key is masked as in the stored message, and a private key that has begun but not ended is held back whole. */
export function shownReplyText(text: string): string {
  const redacted = redactSecretsInText(text);
  for (const match of redacted.matchAll(/-----BEGIN [A-Z ]*PRIVATE KEY-----/g)) {
    const body = redacted.slice(match.index + match[0].length);
    if (!/-----END [A-Z ]*PRIVATE KEY-----/.test(body)) return redacted.slice(0, match.index);
  }
  return redacted;
}

export function forgetLiveReplies(): void {
  for (const threadId of Array.from(replies.keys())) clear(threadId);
}
