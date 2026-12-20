import { lstat, opendir, realpath, rm } from "node:fs/promises";
import { isAbsolute, join, relative } from "node:path";

import type { BotFiles, BotFilesChat, BotFilesContents, BotFilesItem, BotFilesRefusal, BotFilesReport } from "../../packages/shared/storage-api.ts";
import { measure } from "./disk-clean.ts";
import { rebaseOwnFolder } from "./own-folders.ts";

const ID = /^[A-Za-z0-9_-]{1,128}$/;
const TOP_ITEMS = 3;
const FRESH_MS = 30_000;
const LISTING_WAIT_MS = 2_500;

export interface BotFilesDeps {
  dataDir: string;
  scratchRoot: string;
  bots(): ReadonlyArray<{ id: string; name: string }>;
  chatOwning(botId: string, chatId: string): { title: string; lastUsedAt: number; folderInUse: boolean } | null;
  storedRoomFolders(): ReadonlyArray<string | null | undefined>;
  listingWaitMs?: number;
  now?: () => number;
}

export type Cleaned = { ok: true; freedBytes: number } | { ok: false; refusal: BotFilesRefusal };

const total = (items: readonly { bytes: number }[]) => items.reduce((sum, item) => sum + item.bytes, 0);

async function plainFolder(path: string): Promise<"folder" | "missing" | "other"> {
  try { return (await lstat(path)).isDirectory() ? "folder" : "other"; } catch { return "missing"; }
}

async function idFolders(dir: string): Promise<string[]> {
  const names: string[] = [];
  const handle = await opendir(dir).catch(() => null);
  if (handle) for await (const entry of handle) if (entry.isDirectory() && ID.test(entry.name)) names.push(entry.name);
  return names;
}

async function contentsOf(dir: string): Promise<BotFilesContents> {
  const items: BotFilesItem[] = [];
  const handle = await opendir(dir).catch(() => null);
  if (handle) for await (const entry of handle) {
    items.push({ name: entry.name, folder: entry.isDirectory(), bytes: await measure(join(dir, entry.name), { entries: Number.POSITIVE_INFINITY }) });
  }
  items.sort((a, b) => b.bytes - a.bytes);
  const rest = items.slice(TOP_ITEMS);
  return { bytes: total(items), items: items.slice(0, TOP_ITEMS), otherCount: rest.length, otherBytes: total(rest) };
}

function createFolderSizes(now: () => number) {
  const known = new Map<string, { contents?: BotFilesContents; at: number; running?: Promise<void> }>();
  let queue: Promise<void> = Promise.resolve();

  function refresh(path: string): void {
    const entry = known.get(path) ?? { at: 0 };
    known.set(path, entry);
    if (entry.running || (entry.contents && now() - entry.at < FRESH_MS)) return;
    entry.running = queue = queue.then(async () => {
      const contents = await contentsOf(path).catch(() => undefined);
      entry.running = undefined;
      if (contents) Object.assign(entry, { contents, at: now() });
    });
  }

  return {
    async measureWithin(paths: readonly string[], waitMs: number): Promise<void> {
      for (const path of known.keys()) if (!paths.includes(path)) known.delete(path);
      for (const path of paths) refresh(path);
      let timer: NodeJS.Timeout | undefined;
      await Promise.race([
        Promise.all(paths.map((path) => known.get(path)?.running)),
        new Promise((done) => { timer = setTimeout(done, waitMs); }),
      ]);
      clearTimeout(timer);
    },
    contents: (path: string) => known.get(path)?.contents,
    measuring: (path: string) => Boolean(known.get(path)?.running),
    forget: (path: string) => void known.delete(path),
  };
}

export function createBotFiles(deps: BotFilesDeps) {
  const now = deps.now ?? Date.now;
  const sizes = createFolderSizes(now);
  const chatsRoot = join(deps.dataDir, "task-workspaces");
  const ownRoot = join(deps.dataDir, "workspaces");
  const knownBytes = (bot: BotFiles) => total(bot.chats.map((chat) => ({ bytes: chat.contents?.bytes ?? 0 }))) + (bot.ownFolder?.bytes ?? 0);

  function roomWorksIn(path: string): boolean {
    return deps.storedRoomFolders().some((stored) => {
      if (!stored) return false;
      const from = relative(path, rebaseOwnFolder(stored, deps.dataDir, () => true) ?? stored);
      return !from.startsWith("..") && !isAbsolute(from);
    });
  }

  async function report(): Promise<BotFilesReport> {
    const names = new Map(deps.bots().map((bot) => [bot.id, bot.name]));
    const botIds = [...new Set([...names.keys(), ...await idFolders(chatsRoot)])].filter((id) => ID.test(id));
    const found = await Promise.all(botIds.map(async (botId) => ({
      botId,
      own: await plainFolder(join(ownRoot, botId)) === "folder" ? join(ownRoot, botId) : null,
      chatIds: await idFolders(join(chatsRoot, botId)),
    })));
    const listed = found.filter((bot) => bot.own || bot.chatIds.length > 0);
    const paths = [deps.scratchRoot, ...listed.flatMap((bot) => [...(bot.own ? [bot.own] : []), ...bot.chatIds.map((chatId) => join(chatsRoot, bot.botId, chatId))])];
    await sizes.measureWithin(paths, deps.listingWaitMs ?? LISTING_WAIT_MS);

    const bots: BotFiles[] = await Promise.all(listed.map(async (bot) => {
      const chats: BotFilesChat[] = await Promise.all(bot.chatIds.map(async (chatId) => {
        const path = join(chatsRoot, bot.botId, chatId);
        const chat = deps.chatOwning(bot.botId, chatId);
        const lastUsedAt = chat?.lastUsedAt ?? (await lstat(path).catch(() => null))?.mtimeMs ?? 0;
        return { chatId, ...(chat ? { title: chat.title } : {}), lastUsedAt, contents: sizes.contents(path), ...(roomWorksIn(path) ? { room: true as const } : {}) };
      }));
      chats.sort((a, b) => (b.contents?.bytes ?? -1) - (a.contents?.bytes ?? -1));
      return { botId: bot.botId, name: names.get(bot.botId), ownFolder: bot.own ? { path: bot.own, bytes: sizes.contents(bot.own)?.bytes } : null, chats };
    }));
    bots.sort((a, b) => knownBytes(b) - knownBytes(a));
    return { folder: chatsRoot, bots, scratchBytes: sizes.contents(deps.scratchRoot)?.bytes, measuring: paths.some((path) => sizes.measuring(path) || !sizes.contents(path)) };
  }

  async function removableChatFolder(botId: string, chatId: string): Promise<{ path: string } | { refusal: BotFilesRefusal }> {
    if (!ID.test(botId) || !ID.test(chatId)) return { refusal: "invalid" };
    const path = join(chatsRoot, botId, chatId);
    for (const step of [chatsRoot, join(chatsRoot, botId), path]) {
      const kind = await plainFolder(step);
      if (kind !== "folder") return { refusal: kind === "missing" ? "missing" : "linked" };
    }
    const real = await Promise.all([realpath(path), realpath(chatsRoot)]).catch(() => null);
    if (!real) return { refusal: "missing" };
    if (real[0] !== join(real[1], botId, chatId)) return { refusal: "linked" };
    if (roomWorksIn(path)) return { refusal: "room" };
    if (deps.chatOwning(botId, chatId)?.folderInUse) return { refusal: "working" };
    return { path };
  }

  async function clean(botId: string, chatId: string): Promise<Cleaned> {
    const removable = await removableChatFolder(botId, chatId);
    if ("refusal" in removable) return { ok: false, refusal: removable.refusal };
    const before = (sizes.contents(removable.path) ?? await contentsOf(removable.path)).bytes;
    sizes.forget(removable.path);
    try {
      await rm(removable.path, { recursive: true });
    } catch (error) {
      console.warn(`[bot-files] could not finish removing a chat's work folder: ${(error as Error).message}`);
      return { ok: false, refusal: "failed" };
    }
    return { ok: true, freedBytes: before };
  }

  return { report, clean };
}
