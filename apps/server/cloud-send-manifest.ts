import { attachmentNames, type ChatStore } from "./cloud-chat-merge.ts";
import { listBotFiles, type BotFile } from "./cloud-send-files.ts";
import { chatHeads, conversationSettings } from "./cloud-send-chats.ts";
import { automationSwitches, routineRunIds, type MoveKindsDeps } from "./cloud-send-kinds.ts";
import type { CloudSendSummary } from "./cloud-send.ts";
import type { BotRecord } from "./store.ts";

export interface ManifestConversation { threadId: string; bot: string; rows: number; newest: string; settings: Record<string, unknown> }

export interface CloudSendManifest {
  v: 1;
  appVersion: string;
  items: CloudSendSummary["items"];
  conversations: ManifestConversation[];
  attachments: string[];
  files: BotFile[];
  automations: Array<{ key: string; on: boolean }>;
  runs: Array<{ id: string; routine: string }>;
}

export interface ManifestSources {
  summary(): CloudSendSummary;
  store: ChatStore & { bots: BotRecord[] };
  dataDir: string;
  heads(): Map<string, { lastId: string; rows: number }>;
  kinds?: MoveKindsDeps;
  bot: string;
}

export async function cloudSendManifest(sources: ManifestSources): Promise<CloudSendManifest> {
  const summary = sources.summary();
  const { store, bot, kinds } = sources;
  const counts = sources.heads();
  const conversations: ManifestConversation[] = chatHeads(store.bots.filter(({ id }) => id === bot)).map((head) => ({
    threadId: head.threadId, bot: head.bot, rows: counts.get(head.threadId)?.rows ?? 0, newest: head.lastId,
    settings: conversationSettings(store, head),
  }));
  const attachments = new Set<string>();
  for (const { threadId } of conversations) for (const row of store.messagesFor(threadId)) for (const name of attachmentNames(row, sources.dataDir)) attachments.add(name);
  return { v: 1, appVersion: summary.appVersion, items: summary.items,
    conversations, attachments: [...attachments].sort(), files: await listBotFiles(sources.dataDir, summary.items.length ? [bot] : []),
    automations: kinds ? automationSwitches(kinds, bot) : [], runs: kinds ? routineRunIds(kinds, bot) : [] };
}
