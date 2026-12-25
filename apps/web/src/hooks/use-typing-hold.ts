import { useEffect, useRef, useState } from "react";

import { isBotTextRow } from "@/components/chat-bubble";
import type { Message } from "@/state/store";

/** Grok Bot shows "Typing…" at least this long before each bot bubble lands (ms). */
export const TYPING_MIN_MS = 500;

export interface TypingHoldState {
  known: Set<string>;
  heldAt: Map<string, number>;
  openedAt: number;
}

export interface TypingHold {
  rows: Message[];
  typing: boolean;
  wakeAt: number;
}

export function newTypingHold(messages: readonly Message[], now: number): TypingHoldState {
  return { known: new Set(messages.map((message) => message.id)), heldAt: new Map(), openedAt: now };
}

export function holdRows(messages: readonly Message[], state: TypingHoldState, { botId, busy, now, shownAlready }: { botId: string; busy: boolean; now: number; shownAlready?: (id: string) => boolean }): TypingHold {
  const release = (): TypingHold => {
    for (const message of messages) state.known.add(message.id);
    state.heldAt.clear();
    return { rows: messages as Message[], typing: false, wakeAt: Infinity };
  };
  for (;;) {
    const at = messages.findIndex((message) => !state.known.has(message.id) && message.at > state.openedAt - 2_000 && isBotTextRow(message, botId) && Boolean(message.text?.trim()) && !shownAlready?.(message.id));
    if (at < 0) return release();
    if (messages.slice(at).some((message) => message.role === "user")) return release();
    for (const message of messages.slice(0, at)) state.known.add(message.id);
    const held = messages[at]!;
    const since = state.heldAt.get(held.id) ?? now;
    state.heldAt.set(held.id, since);
    const typed = since + TYPING_MIN_MS;
    const rows = messages.slice(0, at);
    if (now < typed) return { rows, typing: true, wakeAt: typed };
    if (!busy) return release();
    state.heldAt.delete(held.id);
    const next = messages.findIndex((message, index) => index > at && isBotTextRow(message, botId));
    for (const message of messages.slice(at, next < 0 ? messages.length : next)) state.known.add(message.id);
  }
}

export function useTypingHold(key: string, messages: readonly Message[], botId: string, busy: boolean, shownAlready?: (id: string) => boolean): TypingHold {
  const [, wake] = useState(0);
  const state = useRef<{ key: string; hold: TypingHoldState } | null>(null);
  const cut = useRef<{ source: readonly Message[]; rows: Message[] } | null>(null);
  const now = Date.now();
  if (!state.current || state.current.key !== key) state.current = { key, hold: newTypingHold(messages, now) };
  const result = holdRows(messages, state.current.hold, { botId, busy, now, shownAlready });
  let rows = result.rows;
  if (rows !== messages) {
    const last = cut.current;
    if (last && last.source === messages && last.rows.length === rows.length) rows = last.rows;
    else cut.current = { source: messages, rows };
  }
  const { wakeAt } = result;
  useEffect(() => {
    if (!Number.isFinite(wakeAt)) return;
    const timer = setTimeout(() => wake((tick) => tick + 1), Math.max(0, wakeAt - Date.now()));
    return () => clearTimeout(timer);
  }, [wakeAt]);
  return { ...result, rows };
}
