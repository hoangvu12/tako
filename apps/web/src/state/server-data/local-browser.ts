import { useEffect, useState } from "react";

import { THIS_DEVICE } from "@/lib/device-facts";
import { closePath, localBrowserFixture, parseLocalBrowser, recentPath, type LocalBrowserState } from "@/lib/local-browser";
import { sendTo } from "./changes";
import type { Read } from "./read";
import { useRead } from "./use-read";

const A_BROWSER_THAT_OPENS_OR_CLOSES_SENDS_NO_EVENT_MS = 5_000;
const NO_FIRST_ANSWER_ASK_AGAIN_MS = 1_000;
const NOTHING_OPEN: LocalBrowserState = { open: false, closed: null };

const localBrowser = (botId: string, threadId: string | undefined): Read<LocalBrowserState> => ({
  path: recentPath(botId, threadId),
  due: { afterMs: A_BROWSER_THAT_OPENS_OR_CLOSES_SENDS_NO_EVENT_MS },
  whileRunning: { isRunning: () => true, askEveryMs: A_BROWSER_THAT_OPENS_OR_CLOSES_SENDS_NO_EVENT_MS },
  answer: (body) => parseLocalBrowser(body, botId, threadId),
  alwaysOfThisServer: true,
});

export function useLocalBrowser(botId: string, threadId: string | undefined, enabled: boolean): LocalBrowserState & { known: boolean } {
  const fixture = localBrowserFixture();
  const { value, failed, askAgain } = useRead(enabled && !fixture ? localBrowser(botId, threadId) : null);
  const of = recentPath(botId, threadId);
  const [missed, setMissed] = useState({ of, times: 0 });
  const misses = missed.of === of ? missed.times : 0;
  const isMissing = failed && !value;
  useEffect(() => {
    if (!isMissing) return;
    const timer = setTimeout(() => void askAgain().then(() => setMissed({ of, times: misses + 1 })),
      misses ? A_BROWSER_THAT_OPENS_OR_CLOSES_SENDS_NO_EVENT_MS : NO_FIRST_ANSWER_ASK_AGAIN_MS);
    return () => clearTimeout(timer);
  }, [isMissing, of, misses]);
  return { ...(fixture ?? value ?? NOTHING_OPEN), known: Boolean(fixture ?? value) || !enabled || (isMissing && misses > 0) };
}

export async function closeLocalBrowser(botId: string, threadId: string | undefined): Promise<boolean> {
  const answer = await sendTo<{ closed?: unknown } | null>(THIS_DEVICE, { path: closePath(botId, threadId), method: "POST", body: {} });
  return answer?.closed === true;
}
