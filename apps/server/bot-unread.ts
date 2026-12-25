import { onBotRow } from "../../packages/shared/wire.ts";

export function taskCountsAsBotUnread(task: { unread?: boolean; routineRunId?: string; background?: true; chatGroup?: unknown }): boolean {
  return Boolean(task.unread) && onBotRow(task);
}
