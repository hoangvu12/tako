import { useEffect, useReducer, useRef, useSyncExternalStore } from "react";

import { useBotPanel } from "@/hooks/use-bot-panel";
import { useCall, type CallView } from "@/lib/call/link";
import type { Bot } from "@/state/store";
import { formatCallDuration } from "../../../../../../packages/shared/live-call";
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

export type CallPlace = "name" | "message-box" | "over-picture" | "elsewhere";

const PICTURE = "[data-media-viewer]";
const pictureOpen = () => document.querySelector(PICTURE) !== null;

function watchPictures(changed: () => void): () => void {
  const observer = new MutationObserver(changed);
  observer.observe(document.body, { childList: true });
  return () => observer.disconnect();
}
const never = () => () => {};

export function useCallPlace(bot: Pick<Bot, "id" | "threadId">, call: CallView | undefined): CallPlace | null {
  const side = useBotPanel().shown;
  const picture = useSyncExternalStore(call ? watchPictures : never, pictureOpen, () => false);
  if (!call) return null;
  if (call.botId !== bot.id || call.threadId !== bot.threadId) return "elsewhere";
  return picture ? "over-picture" : side ? "message-box" : "name";
}

export function useCallClock(since: number | undefined): string | null {
  const [, secondPassed] = useReducer((count: number) => count + 1, 0);
  useEffect(() => {
    if (since === undefined) return;
    const timer = setInterval(secondPassed, 1_000);
    return () => clearInterval(timer);
  }, [since]);
  return since === undefined ? null : formatCallDuration((Date.now() - since) / 1_000);
}
