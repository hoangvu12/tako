import { attachmentNames, type ChatStore } from "./cloud-chat-merge.ts";
import { listBotFiles, type BotFile } from "./cloud-send-files.ts";
import { chatHeads, conversationSettings } from "./cloud-send-chats.ts";
import { automationSwitches, routineRunIds, type MoveKindsDeps } from "./cloud-send-kinds.ts";
import { journalIds, libraryRows, memoryFiles, memoryLines } from "./cloud-send-memory.ts";
import type { CloudSendSummary } from "./cloud-send.ts";
import { factIdentity } from "./memory-entries.ts";
import { botScope, factsIn, type Scope } from "./memory-library.ts";
import { hashMemoryText } from "./memory-store.ts";
import { learnedState } from "./profile-learned.ts";
import type { BotRecord } from "./store.ts";

export interface ManifestConversation { threadId: string; bot: string; rows: number; newest: string; settings: Record<string, unknown> }

export interface CloudSendManifest {
  v: 1;
  appVersion: string;
  items: CloudSendSummary["items"];
  memory: Array<{ bot: string; path: string; hash: string; lines: string[] }>;
  journal: Array<{ bot: string; ids: string[] }>;
  learned: string[];
  forgotten: string[];
  teams: Array<{ section: string; context: string[] | null; memory: string[] }>;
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
  bot?: string;
  profile?: Scope | null;
}

function memoryOf(botId: string): CloudSendManifest["memory"] {
  const files = memoryFiles(botId).map((file) => ({ bot: botId, path: file.path, hash: hashMemoryText(file.text), lines: memoryLines(file.text) }));
  const library = new Map<string, string[]>();
  for (const fact of factsIn([botScope(botId)], ["live", "history", "quarantine"])) {
    library.set(fact.path, [...library.get(fact.path) ?? [], `${fact.state}:${factIdentity(fact.text)}`]);
  }
  return [...files, ...[...library].map(([path, lines]) => ({ bot: botId, path: `library:${path}`, hash: hashMemoryText(lines.join("\n")), lines }))];
}

export async function cloudSendManifest(sources: ManifestSources): Promise<CloudSendManifest> {
  const summary = sources.summary();
  const { store } = sources;
  const sent = [...new Set(summary.items.filter((item) => item.kind === "bot" && item.id).map((item) => item.id!))];
  const only = sources.bot;
  const counts = sources.heads();
  const conversations: ManifestConversation[] = chatHeads(only === undefined ? store.bots : store.bots.filter((bot) => bot.id === only)).map((head) => ({
    threadId: head.threadId, bot: head.bot, rows: counts.get(head.threadId)?.rows ?? 0, newest: head.lastId,
    settings: conversationSettings(store, head),
  }));
  const attachments = new Set<string>();
  for (const { threadId } of conversations) for (const row of store.messagesFor(threadId)) for (const name of attachmentNames(row, sources.dataDir)) attachments.add(name);
  if (only !== undefined) {
    return { v: 1, appVersion: summary.appVersion, items: summary.items, memory: [], journal: [], learned: [], forgotten: [], teams: [],
      conversations, attachments: [...attachments].sort(), files: await listBotFiles(sources.dataDir, sent),
      automations: sources.kinds ? automationSwitches(sources.kinds, only) : [], runs: sources.kinds ? routineRunIds(sources.kinds, only) : [] };
  }
  return {
    v: 1,
    appVersion: summary.appVersion,
    items: summary.items,
    memory: sent.flatMap(memoryOf),
    journal: sent.map((bot) => ({ bot, ids: journalIds(bot) })).filter((entry) => entry.ids.length),
    learned: [...new Set([...learnedState().learned, ...(sources.profile ? libraryRows(sources.profile) : [])].map((fact) => factIdentity(fact.text)).filter(Boolean))].sort(),
    forgotten: [...new Set(learnedState().removed)].sort(),
    teams: [],
    conversations,
    attachments: [...attachments].sort(),
    files: await listBotFiles(sources.dataDir, sent),
    automations: sources.kinds ? automationSwitches(sources.kinds) : [],
    runs: sources.kinds ? routineRunIds(sources.kinds) : [],
  };
}
