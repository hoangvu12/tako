import { parseChatCommand } from "../../../../packages/shared/chat-commands";
import { parseCompactCommand } from "../../../../packages/shared/compaction";
import { askConfirm } from "@/components/ConfirmDialog";
import type { ComposerSlashCommand } from "./composer-commands";
import { t } from "./i18n";
import { friendlyError } from "./plain-error";
import { compactThread } from "./thread-compaction";
import { api } from "@/state/store";

export function chatCommandRows(place: "room" | "chat" | "compactableChat"): ComposerSlashCommand[] {
  if (place === "room") return [{ kind: "command", id: "new", label: "/new", description: t("composer.command.newRoomDesc") }];
  const clear: ComposerSlashCommand = { kind: "command", id: "clear", label: "/clear", description: t("composer.command.clearDesc") };
  return place === "compactableChat" ? [clear, { kind: "command", id: "compact", label: "/compact", description: t("composer.command.compactDesc") }] : [clear];
}

type Dispatch = (action: { type: "newGroupTask"; groupId: string } | { type: "error"; message: string }) => void;
/** A bot's chat (`botId`) or a room's (`groupId`). */
export type ChatTarget = { botId: string; groupId?: undefined } | { groupId: string; botId?: undefined };

export async function resetConversation(botId: string, threadId: string, dispatch: Dispatch): Promise<void> {
  if (!await askConfirm({ title: t("chat.reset.title"), body: t("chat.reset.body"), confirmLabel: t("chat.reset.confirm") })) return;
  try {
    await api(`/api/bots/${botId}/clear`, { method: "POST", body: JSON.stringify({ threadId }) });
  } catch (cause) {
    dispatch({ type: "error", message: friendlyError(cause) });
  }
}

export function startChatOver(target: ChatTarget, threadId: string, dispatch: Dispatch, clear: () => void): void {
  clear();
  if (target.groupId) dispatch({ type: "newGroupTask", groupId: target.groupId });
  else void resetConversation(target.botId!, threadId, dispatch);
}

export function ranAsChatCommand(input: { text: string; target: ChatTarget; threadId: string; compactable: boolean; dispatch: Dispatch; clear(): void }): boolean {
  const compact = input.compactable && input.target.botId ? parseCompactCommand(input.text) : null;
  if (compact) {
    input.clear();
    compactThread(input.target.botId!, input.threadId, compact.focus, input.dispatch);
    return true;
  }
  if (!parseChatCommand(input.text)) return false;
  startChatOver(input.target, input.threadId, input.dispatch, input.clear);
  return true;
}
