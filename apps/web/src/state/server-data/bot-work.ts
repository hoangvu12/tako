import type { WireCommand } from "../../../../../packages/shared/bot-work";
import { THIS_DEVICE } from "@/lib/device-facts";
import { ApiError } from "../api";
import { sendTo } from "./changes";
import type { Read } from "./read";
import { useRead } from "./use-read";

type CommandState = WireCommand["state"];
interface CommandOutput { text: string; truncated: boolean; state: CommandState }

const NEW_LINES_EVERY_MS = 1_000;
const commandPath = (threadId: string, id: string) => `/api/threads/${encodeURIComponent(threadId)}/commands/${encodeURIComponent(id)}`;

const outputOf = (threadId: string, id: string, state: CommandState): Read<CommandOutput> => ({
  path: `${commandPath(threadId, id)}/output`,
  due: { afterMs: Infinity },
  workedOutFrom: state,
  answer: (body) => body as CommandOutput,
  whileRunning: { isRunning: (output) => output.state === "running", askEveryMs: NEW_LINES_EVERY_MS },
});

export function useCommandOutput(threadId: string, id: string, state: CommandState): { output: CommandOutput | null; isGone: boolean; failed: boolean; askAgain(): Promise<void> } {
  const { value, failed, whyFailed, askAgain } = useRead(outputOf(threadId, id, state));
  return { output: value, isGone: whyFailed instanceof ApiError && whyFailed.status === 404, failed, askAgain };
}

export const stopCommand = (threadId: string, id: string): Promise<{ stopping: boolean }> => sendTo(THIS_DEVICE, { path: `${commandPath(threadId, id)}/stop`, method: "POST" });

export const stopBotJob = (botId: string, jobId: string): Promise<{ stopped: boolean }> =>
  sendTo(THIS_DEVICE, { path: `/api/bots/${encodeURIComponent(botId)}/bot-jobs/${encodeURIComponent(jobId)}/stop`, method: "POST" });
