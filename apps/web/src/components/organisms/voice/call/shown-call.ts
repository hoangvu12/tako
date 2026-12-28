import { useEffect, useReducer, useRef, useState, useSyncExternalStore } from "react";

import { useBotPanel } from "@/hooks/use-bot-panel";
import { useCall, type CallView } from "@/lib/call/link";
import type { Bot, Message } from "@/state/store";
import { formatCallDuration } from "../../../../../../../packages/shared/live-call";
import { FOLD_MS } from "./morph";

export interface ShownCall {
  call: CallView;
  foldingAway: boolean;
}

export function useShownCall(): ShownCall | null {
  const live = useCall();
  const last = useRef(live);
  const [, gone] = useReducer((count: number) => count + 1, 0);
  if (live) last.current = live;
  useEffect(() => {
    if (live || !last.current) return;
    const timer = setTimeout(() => {
      last.current = null;
      gone();
    }, FOLD_MS);
    return () => clearTimeout(timer);
  }, [live]);
  const call = live ?? last.current;
  return call ? { call, foldingAway: !live } : null;
}

const LINE_WAIT_MS = 1_000;

export function useAwaitedLine(shown: ShownCall | null, messages: readonly Message[]): boolean {
  const [waitedOut, setWaitedOut] = useState<string>();
  const ended = useRef<string>(undefined);
  if (shown) ended.current = shown.foldingAway && shown.call.startedAt !== undefined ? shown.call.callId : undefined;
  const callId = ended.current;
  const awaited = callId !== undefined && callId !== waitedOut && !messages.findLast((message) => message.call?.callId === callId) ? callId : undefined;
  useEffect(() => {
    if (awaited === undefined) return;
    const timer = setTimeout(() => setWaitedOut(awaited), LINE_WAIT_MS);
    return () => clearTimeout(timer);
  }, [awaited]);
  return awaited !== undefined;
}

export type BarsPlace = "name" | "message-box";
export type CallPlace = BarsPlace | "over-picture" | "elsewhere";

const PICTURE = "[data-media-viewer]";
const pictureOpen = () => document.querySelector(PICTURE) !== null;

function watchPictures(changed: () => void): () => void {
  const observer = new MutationObserver(changed);
  observer.observe(document.body, { childList: true });
  return () => observer.disconnect();
}
const never = () => () => {};

export function useBarsPlace(): BarsPlace {
  return useBotPanel().shown ? "message-box" : "name";
}

export function useCallPlace(bot: Pick<Bot, "id" | "threadId">, call: CallView | undefined): CallPlace | null {
  const barsPlace = useBarsPlace();
  const picture = useSyncExternalStore(call ? watchPictures : never, pictureOpen, () => false);
  if (!call) return null;
  if (call.botId !== bot.id || call.threadId !== bot.threadId) return "elsewhere";
  return picture ? "over-picture" : barsPlace;
}

export function useCallClock(since: number | undefined, heldElsewhereAt?: number): string | null {
  const [, secondPassed] = useReducer((count: number) => count + 1, 0);
  const heldAt = useShownCall()?.call.heldAt ?? heldElsewhereAt;
  useEffect(() => {
    if (since === undefined || heldAt !== undefined) return;
    const timer = setInterval(secondPassed, 1_000);
    return () => clearInterval(timer);
  }, [since, heldAt]);
  return since === undefined ? null : formatCallDuration(((heldAt ?? Date.now()) - since) / 1_000);
}
