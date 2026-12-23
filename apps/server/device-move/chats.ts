import { createHash } from "node:crypto";
import { lstat } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";

import { canonicalJson } from "../../../packages/shared/package-format.ts";
import { AppDocs } from "../app-docs.ts";
import { PAGES_FOLDER } from "./places.ts";
import { ATTACHMENTS_DIR } from "../attachments.ts";
import { ATTACHMENT_NAME, attachmentNames } from "../cloud-chat-merge.ts";
import { taskCountsAsBotUnread, type BotRecord, type Message, type Store, type TaskRecord } from "../store.ts";
import { restorePaths } from "../workspace-backup-paths.ts";

type Where = "travels" | "this device only" | "worked out again";

const CHAT_FIELDS: Record<keyof TaskRecord, Where> = {
  threadId: "travels", title: "travels", titleFromFirstMessage: "travels", createdAt: "travels", updatedAt: "travels", lastThreadOrderAt: "travels", askedAt: "travels",
  openedBy: "travels", closedBy: "travels", archivedAt: "travels", pinned: "travels", pinnedMessageId: "travels", snoozedUntil: "travels", projectId: "travels",
  unread: "travels", lastReadMessageId: "travels", rewound: "travels", link: "travels", linkAuto: "travels",
  parent: "travels", subagent: "travels", side: "travels", background: "travels", routineRunId: "travels", outside: "travels", botApi: "travels", private: "travels", inbox: "travels",
  modelSelection: "travels", modelChosen: "travels", fallback: "travels", approvalMode: "travels", autoApprove: "travels", alwaysAllow: "travels",
  surface: "travels", surfaceSource: "travels", cwd: "travels", fileRoots: "travels", usage: "travels", compactIdle: "travels", setupRequest: "travels",
  busy: "this device only", activity: "this device only", turnStartedAt: "this device only", resumeCursors: "this device only", lastInstanceId: "this device only", handedMessages: "this device only", appliedCompactionId: "this device only",
  contextFloor: "this device only", lastContextModel: "this device only", cacheExpiresAt: "this device only", cacheKeepWarm: "this device only", commands: "this device only", hostedOn: "this device only",
  waitingForTeammates: "worked out again", botJobs: "worked out again", sharedChat: "worked out again", openAsks: "worked out again", inboxChangedAt: "worked out again",
};

const only = (record: object, fits: (where: Where | undefined) => boolean) =>
  Object.fromEntries(Object.entries(record).filter(([name, value]) => value !== undefined && fits(CHAT_FIELDS[name as keyof TaskRecord])));

export const folderElsewhere = (cwd: string | null | undefined, dataDir: string): boolean => Boolean(cwd) && !`${cwd}/`.startsWith(`${dataDir}/`);

function carriedChat(chat: TaskRecord, dataDir: string): Record<string, unknown> {
  const { approvalMode, autoApprove, surface, surfaceSource, cwd, fileRoots, ...rest } = only(chat, (where) => where === "travels");
  return {
    ...rest,
    ...(approvalMode === "custom" ? {} : { approvalMode, autoApprove }),
    ...(surface === "local" || surface === "vm" ? {} : { surface, surfaceSource }),
    ...(folderElsewhere(cwd as string | null | undefined, dataDir) ? {} : { cwd }),
    ...(fileRoots ? { fileRoots: (fileRoots as string[]).filter((folder) => !folderElsewhere(folder, dataDir)) } : {}),
  };
}

const threadId = z.string().regex(/^[\w-]{1,200}$/u);
export const carriedChatsSchema = z.object({
  dataDir: z.string().min(1),
  selected: threadId,
  chats: z.array(z.object({ threadId }).loose()).min(1),
  transcripts: z.array(z.object({ threadId, leaf: z.string().nullable(), sha256: z.string() })),
  attachments: z.array(z.object({ name: z.string().regex(ATTACHMENT_NAME), size: z.number() })),
});
export type CarriedChats = z.infer<typeof carriedChatsSchema>;

const digest = (rows: readonly Message[], leaf: string | null) => createHash("sha256").update(canonicalJson([rows, leaf])).digest("hex");

export async function chatsToCarry(store: Pick<Store, "messagesFor" | "activeLeaf">, bot: BotRecord, dataDir: string): Promise<CarriedChats> {
  const names = new Set<string>();
  const transcripts = bot.tasks!.map(({ threadId }) => {
    const rows = store.messagesFor(threadId);
    for (const row of rows) for (const name of attachmentNames(row, dataDir)) names.add(name);
    const leaf = store.activeLeaf(threadId);
    return { threadId, leaf, sha256: digest(rows, leaf) };
  });
  const attachments: CarriedChats["attachments"] = [];
  for (const name of names) {
    const info = await lstat(join(ATTACHMENTS_DIR, name)).catch(() => null);
    if (info?.isFile()) attachments.push({ name, size: info.size });
  }
  return JSON.parse(JSON.stringify({ dataDir, selected: bot.threadId, chats: bot.tasks!.map((chat) => carriedChat(chat, dataDir)), transcripts, attachments })) as CarriedChats;
}

export function pagesShown(store: Pick<Store, "messagesFor">, bot: BotRecord, dataDir: string): string[] {
  const docs = new AppDocs(join(dataDir, PAGES_FOLDER));
  const shown = bot.tasks!.flatMap(({ threadId }) => store.messagesFor(threadId)).flatMap(({ app }) => (app ? [...app.history ?? [], app.doc] : []));
  return [...new Set(shown.flatMap((doc) => docs.filesOf(doc)))].map((path) => `${PAGES_FOLDER}/${path}`);
}

type ArrivingStore = Pick<Store, "messagesFor" | "activeLeaf" | "replaceTranscript" | "ownBot" | "botByThread" | "patchBot" | "deleteTasks">;

export function chatsThatDiffer(store: ArrivingStore, dataDir: string, carried: CarriedChats): string[] {
  const back = restorePaths(dataDir, carried.dataDir);
  const asSent = (row: Message) => { const copy = structuredClone(row); if (dataDir !== carried.dataDir) back.message(copy); return copy; };
  return carried.transcripts.filter(({ threadId, sha256 }) => digest(store.messagesFor(threadId).map(asSent), store.activeLeaf(threadId)) !== sha256).map(({ threadId }) => threadId);
}

export async function attachmentsMissing({ attachments }: CarriedChats): Promise<string[]> {
  const missing: string[] = [];
  for (const { name, size } of attachments) if ((await lstat(join(ATTACHMENTS_DIR, name)).catch(() => null))?.size !== size) missing.push(name);
  return missing;
}

export function placeTranscript(store: ArrivingStore, botId: string, dataDir: string, carried: CarriedChats, threadId: string, rows: Message[]): void {
  const sent = carried.transcripts.find((one) => one.threadId === threadId);
  const owner = store.botByThread(threadId);
  if (!sent || (owner && owner.id !== botId)) throw new Error("This move only reaches its own bot.");
  const paths = restorePaths(carried.dataDir, dataDir);
  if (dataDir !== carried.dataDir) for (const row of rows) paths.message(row);
  store.replaceTranscript(threadId, rows, sent.leaf);
}

export function placeChats(store: ArrivingStore, botId: string, dataDir: string, { dataDir: from, selected, chats }: CarriedChats): void {
  const paths = restorePaths(from, dataDir);
  const arriving = chats.map((chat) => {
    const sent = only(chat, (where) => where === "travels");
    if (from !== dataDir) paths.fields(sent);
    return { ...sent, resumeCursors: {}, activity: "idle", busy: false } as unknown as TaskRecord;
  });
  const gone = (store.ownBot(botId)!.tasks ?? []).filter((held) => !arriving.some((chat) => chat.threadId === held.threadId));
  const { rewound, pinnedMessageId } = arriving.find((chat) => chat.threadId === selected)!;
  store.patchBot(botId, { tasks: [...arriving, ...gone], threadId: selected, rewound, pinnedMessageId, unread: arriving.some(taskCountsAsBotUnread) });
  store.deleteTasks(botId, gone.map(({ threadId }) => threadId));
  const { tasks = [], threadId } = store.ownBot(botId)!;
  const kept = tasks.map((chat) => only(chat, (where) => where === "travels"));
  if (threadId !== selected || canonicalJson(kept) !== canonicalJson(arriving.map((chat) => only(chat, (where) => where === "travels")))) throw new Error("The bot's chats did not arrive as they were.");
}
