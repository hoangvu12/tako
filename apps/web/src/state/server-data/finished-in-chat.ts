import type { CallTurn } from "../../../../../packages/shared/voice-call";
import { snapshotArrays } from "../api";
import type { Due } from "./read";
import { useRead, type Shown } from "./use-read";

const FINISHED_SO_IT_STAYS_THE_SAME: Due = { afterMs: Infinity };

function outputIn(body: unknown): string {
  const { output } = body as { output?: unknown };
  if (typeof output !== "string") throw new Error("Invalid tool result");
  return output;
}

export const useWholeToolOutput = (step: { threadId: string; messageId: string } | undefined, preview: string | undefined): Shown<string> => useRead(step ? {
  path: `/api/threads/${encodeURIComponent(step.threadId)}/messages/${encodeURIComponent(step.messageId)}/tool`,
  due: FINISHED_SO_IT_STAYS_THE_SAME,
  answer: outputIn,
  workedOutFrom: String(preview?.length ?? 0),
} : null);

export const useCallWords = (callId: string | undefined, threadId: string): Shown<{ turns: CallTurn[] }> => useRead(callId ? {
  path: `/api/voice/call/${encodeURIComponent(callId)}/words?threadId=${encodeURIComponent(threadId)}`,
  due: FINISHED_SO_IT_STAYS_THE_SAME,
  answer: (body) => snapshotArrays(body as { turns: CallTurn[] }, "turns"),
} : null);
