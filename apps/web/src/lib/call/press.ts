import { useSyncExternalStore } from "react";

import type { Bot } from "@/state/store";
import { currentCall, endCall, startCall } from "../call";
import { liveCallEnabled } from "../feature-flags";
import { currentLink, openCall, useCall, type CallLink, type CallTarget } from "./link";

let awaitingSwitch: { to: CallTarget; during: CallLink } | null = null;
const watchers = new Set<() => void>();

function ask(next: typeof awaitingSwitch): void {
  awaitingSwitch = next;
  for (const watcher of watchers) watcher();
}

function watchAsk(changed: () => void): () => void {
  watchers.add(changed);
  return () => watchers.delete(changed);
}

const awaitingSwitchNow = () => awaitingSwitch;

export function useCallAwaitingSwitch(): CallTarget | null {
  useCall();
  const now = useSyncExternalStore(watchAsk, awaitingSwitchNow, awaitingSwitchNow);
  return now && now.during === currentLink() ? now.to : null;
}

export function answerSwitch(yes: boolean): void {
  const now = awaitingSwitch;
  ask(null);
  if (yes && now) openCall(now.to);
}

export function pressCall(bot: Pick<Bot, "id" | "threadId">): void {
  const link = currentLink();
  if (currentCall() === bot.id) {
    if (link) link.hangUp();
    else endCall(bot.id);
  } else if (!liveCallEnabled()) startCall(bot.id);
  else if (link && link.view().phase !== "trouble") ask({ to: { botId: bot.id, threadId: bot.threadId }, during: link });
  else openCall({ botId: bot.id, threadId: bot.threadId });
}
