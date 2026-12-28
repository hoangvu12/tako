import { useState } from "react";
import { t } from "@/lib/i18n";
import { chunkIds, isIdle, summarizeDelete, type DeleteResponse } from "@/lib/bulk-select";
import { friendlyError } from "@/lib/plain-error";
import { api, currentTaskBot, useStore, type Action, type Bot, type BotAnnouncement } from "@/state/store";
import { ConfirmDialog } from "@/components/molecules/ConfirmDialog";
import { apartThread } from "../../../../../../packages/shared/wire";

export function allThreadRows(bot: Bot) {
  return (bot.tasks ?? []).filter((task) => !apartThread(task)).map((task) => {
    const thread = currentTaskBot(bot, task.threadId);
    return { ...task, busy: thread.busy, activity: thread.activity };
  });
}

type Dispatch = (action: Action) => void;

async function deleteThreads(botId: string, threadIds: string[], dispatch: Dispatch): Promise<{ responses: DeleteResponse[]; error?: string }> {
  const responses: DeleteResponse[] = [];
  try {
    for (const part of chunkIds(threadIds)) {
      const response = await api<DeleteResponse & { bot?: BotAnnouncement }>(`/api/bots/${botId}/tasks/delete`, { method: "POST", body: JSON.stringify({ threadIds: part }) });
      responses.push(response);
      if (response.bot) dispatch({ type: "botPatched", bot: response.bot });
    }
    return { responses };
  } catch (error) {
    const message = friendlyError(error);
    dispatch({ type: "error", message });
    return { responses, error: message };
  }
}

function keptOrFailedNotice({ responses, error }: Awaited<ReturnType<typeof deleteThreads>>): string | null {
  const { deleted, busy, missing } = summarizeDelete(responses);
  if (!busy && !missing && !error) return null;
  return [
    t("task.bulk.result", { count: deleted }),
    busy > 0 ? t("task.bulk.resultBusy", { count: busy }) : null,
    missing > 0 ? t("task.bulk.resultMissing", { count: missing }) : null,
    error ? t("task.bulk.resultError", { message: error }) : null,
  ].filter(Boolean).join(" ");
}

export async function deleteAllThreads(bot: Bot, dispatch: Dispatch): Promise<void> {
  const text = keptOrFailedNotice(await deleteThreads(bot.id, allThreadRows(bot).map((row) => row.threadId), dispatch));
  if (text) dispatch({ type: "notice", notice: { kind: "note", botName: null, text } });
}

export function deleteAllThreadsCopy(rows: ReturnType<typeof allThreadRows>) {
  const startsFresh = rows.every(isIdle);
  return {
    title: t("task.deleteAllConversationsConfirm", { count: rows.length }),
    body: t(rows.length > 0 && startsFresh ? "confirm.bulkDeleteFresh" : "confirm.bulkDelete"),
    confirmLabel: t("task.bulk.delete", { count: rows.length }),
  };
}

export function useDeleteAllThreads() {
  const { state, dispatch } = useStore();
  const [botId, setBotId] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const bot = botId === null ? undefined : state.bots.find((candidate) => candidate.id === botId);
  const run = () => {
    if (!bot || pending) return;
    setPending(true);
    void deleteAllThreads(bot, dispatch).finally(() => { setPending(false); setBotId(null); });
  };
  const dialog = <ConfirmDialog open={bot !== undefined} offWithDeviceOf={bot} {...deleteAllThreadsCopy(bot ? allThreadRows(bot) : [])}
    pending={pending} onCancel={() => { if (!pending) setBotId(null); }} onConfirm={run} />;
  return { ask: setBotId, dialog };
}
