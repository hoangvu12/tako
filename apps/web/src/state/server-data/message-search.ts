import { useState } from "react";

import type { SearchHit } from "@/lib/search-hit";
import { useSettledText } from "@/lib/use-settled-text";
import type { DeviceName, MissingDevices } from "../../../../../packages/shared/device-link";
import { snapshotArrays } from "../api";
import type { Read } from "./read";
import { useRead } from "./use-read";

type Answer = { hits: SearchHit[] } & MissingDevices;

interface Where {
  limit: number;
  threadId?: string;
  typingPauseMs: number;
}

export interface FoundMessages {
  hits: readonly SearchHit[];
  missingDevices: readonly DeviceName[];
  isWaiting: boolean;
  whyFailed: Error | null;
  askAgain(): Promise<void>;
}

const NOTHING: Answer = { hits: [] };
const NO_DEVICES: readonly DeviceName[] = [];

const messagesWith = (words: string, { limit, threadId }: Where): Read<Answer> => ({
  path: `/api/search?q=${encodeURIComponent(words)}&limit=${limit}${threadId ? `&threadId=${encodeURIComponent(threadId)}` : ""}`,
  due: { afterMs: Infinity },
  answer: (body) => snapshotArrays(body as Answer, "hits"),
  neverRemembered: true,
});

function thoseThatHold(words: string, hits: readonly SearchHit[]): SearchHit[] {
  const wanted = words.toLowerCase().replace(/\s+/g, " ");
  return hits.flatMap((hit) => {
    const matchStart = hit.snippet.toLowerCase().indexOf(wanted);
    return matchStart < 0 ? [] : [{ ...hit, matchStart, matchLength: wanted.length }];
  });
}

export function useMessageSearch(typed: string, where: Where, isOnScreen = true): FoundMessages {
  const words = typed.trim();
  const isTyping = useSettledText(words, where.typingPauseMs) !== words;
  const { value, whyFailed, askAgain } = useRead(isOnScreen && words && !isTyping ? messagesWith(words, where) : null);
  const [last, setLast] = useState(NOTHING);
  if (value && value !== last) setLast(value);
  if (!words && last !== NOTHING) setLast(NOTHING);
  const untilAnswered = whyFailed || !words ? NOTHING : last;
  return {
    hits: value?.hits ?? thoseThatHold(words, untilAnswered.hits),
    missingDevices: (value ?? untilAnswered).missingDevices ?? NO_DEVICES,
    isWaiting: words !== "" && !value && !whyFailed,
    whyFailed,
    askAgain,
  };
}
