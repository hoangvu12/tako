import type { WireCommand } from "../../../../packages/shared/bot-work";
import { api } from "./api";

const commandPath = (threadId: string, id: string) => `/api/threads/${encodeURIComponent(threadId)}/commands/${encodeURIComponent(id)}`;

export function stopBotJob(botId: string, jobId: string): Promise<{ stopped: boolean }> {
  return api(`/api/bots/${encodeURIComponent(botId)}/bot-jobs/${encodeURIComponent(jobId)}/stop`, { method: "POST" });
}

export function readCommandOutput(threadId: string, id: string): Promise<{ text: string; truncated: boolean; state: WireCommand["state"] }> {
  return api(`${commandPath(threadId, id)}/output`, { background: true });
}

export function stopCommand(threadId: string, id: string): Promise<{ stopping: boolean }> {
  return api(`${commandPath(threadId, id)}/stop`, { method: "POST" });
}
