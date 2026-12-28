import { parseChatCommand } from "../../../../packages/shared/chat-commands";
import { parseCompactCommand } from "../../../../packages/shared/compaction";
import type { Ask } from "@/components/organisms/app-frame/AskConfirm";
import type { ComposerSlashCommand } from "./composer-commands";
import { t } from "./i18n";
import { friendlyError } from "./plain-error";
import { compactThread } from "./thread-compaction";
import { api } from "@/state/store";

export function chatCommandRows(compactable: boolean): ComposerSlashCommand[] {
  const clear: ComposerSlashCommand = { kind: "command", id: "clear", label: "/clear", description: t("composer.command.clearDesc") };
  return compactable ? [clear, { kind: "command", id: "compact", label: "/compact", description: t("composer.command.compactDesc") }] : [clear];
}

type Dispatch = (action: { type: "error"; message: string; threadId: string }) => void;

export async function resetConversation(ask: Ask, botId: string, threadId: string, dispatch: Dispatch): Promise<void> {
  if (!await ask({ title: t("chat.reset.title"), body: t("chat.reset.body"), confirmLabel: t("chat.reset.confirm") })) return;
  try {
    await api(`/api/bots/${botId}/clear`, { method: "POST", body: JSON.stringify({ threadId }) });
  } catch (cause) {
    dispatch({ type: "error", message: friendlyError(cause), threadId });
  }
}

export function startChatOver(ask: Ask, botId: string, threadId: string, dispatch: Dispatch, clear: () => void): void {
  clear();
  void resetConversation(ask, botId, threadId, dispatch);
}

export function ranAsChatCommand(input: { ask: Ask; text: string; botId: string; threadId: string; compactable: boolean; dispatch: Dispatch; clear(): void }): boolean {
  const compact = input.compactable ? parseCompactCommand(input.text) : null;
  if (compact) {
    input.clear();
    compactThread(input.botId, input.threadId, compact.focus, input.dispatch);
    return true;
  }
  if (!parseChatCommand(input.text)) return false;
  startChatOver(input.ask, input.botId, input.threadId, input.dispatch, input.clear);
  return true;
}
