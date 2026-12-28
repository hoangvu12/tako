import { useMemo } from "react";
import type { Message } from "@/state/store";
import type { TurnLive } from "@/state/turn-status";
import { friendlyNowPhrases } from "@/lib/friendly-activity";
import { turnNowPhrases } from "@/lib/live-activity";
import { turnCalls } from "@/lib/live-step-words";

export function useTurnNow(messages: readonly Message[], lastMessage: Message | undefined, live: TurnLive) {
  const status = live.status;
  const exact = turnNowPhrases(status, lastMessage);
  const calls = useMemo(() => turnCalls(messages), [messages]);
  const shown = friendlyNowPhrases(status, lastMessage, calls);
  return {
    phrases: shown.phrases,
    fun: shown.fun,
    phase: shown.phase,
    size: shown.size,
    detail: exact?.phrases[0],
    hover: exact?.hover,
    quiet: status && "quiet" in status ? status.quiet : undefined,
  };
}
