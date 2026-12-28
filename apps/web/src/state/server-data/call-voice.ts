import { useEffect, useState } from "react";

import { friendlyError } from "@/lib/plain-error";
import type { CallVoiceOnDevice } from "../../../../../packages/shared/voice-presets";
import { useChanges } from "./changes";
import type { Read } from "./read";
import { useRead } from "./use-read";

const A_DOWNLOAD_ON_ANOTHER_COMPUTER_SENDS_NO_EVENT_MS = 1_000;
const SETTLED: ReadonlySet<CallVoiceOnDevice["phase"]> = new Set(["ready", "cannot-run"]);

const callVoice = (threadId: string): Read<CallVoiceOnDevice> => ({
  path: `/api/threads/${encodeURIComponent(threadId)}/call-voice`,
  due: { afterMs: A_DOWNLOAD_ON_ANOTHER_COMPUTER_SENDS_NO_EVENT_MS },
  answer: (body) => body as CallVoiceOnDevice,
  whileRunning: { isRunning: ({ phase }) => !SETTLED.has(phase), askEveryMs: A_DOWNLOAD_ON_ANOTHER_COMPUTER_SENDS_NO_EVENT_MS },
  neverRemembered: true,
  alwaysOfThisServer: true,
});

export function useCanSaySamples(threadId: string | null): boolean {
  return useRead(threadId === null ? null : callVoice(threadId)).value?.canSaySamples === true;
}

export function useCallVoice(threadId: string) {
  const read = callVoice(threadId);
  const { value: voice, failed, askAgain } = useRead(read);
  const { saveForReply } = useChanges(read, "only this read");
  const [refusal, setRefusal] = useState<string | null>(null);
  const hasNoFirstAnswer = failed && !voice;
  useEffect(() => {
    if (!hasNoFirstAnswer) return;
    const timer = setInterval(() => void askAgain(), A_DOWNLOAD_ON_ANOTHER_COMPUTER_SENDS_NO_EVENT_MS);
    return () => clearInterval(timer);
  }, [hasNoFirstAnswer, threadId]);
  const act = (method: "POST" | "DELETE") => () => {
    setRefusal(null);
    saveForReply<CallVoiceOnDevice>({ of: "files", path: read.path, method, replied: (_kept, now) => now }).catch((cause) => setRefusal(friendlyError(cause)));
  };
  return { voice, refusal, download: act("POST"), stop: act("DELETE") };
}
