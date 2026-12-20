import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import type { ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vite-plus/test";

import type { BotFilesReport } from "../../../packages/shared/storage-api.ts";
import { syncImportedSkillLinks } from "../imported-skills.ts";
import type { RequestAuth } from "../request-auth.ts";
import { removeTempDir } from "../testing/cleanup.ts";
import { createBotFilesRoutes } from "./bot-files.ts";
import { PASS, type RouteContext } from "./table.ts";

const KB = 1024;
const OWNER: RequestAuth = { kind: "loopback", scopes: ["admin", "client"] };
const BOT_SHELL: RequestAuth = { kind: "loopback", scopes: ["client"], trust: "service" };
const LAST_USED = Date.UTC(2026, 10, 3);
const FOLDER_CHANGED = new Date(Date.UTC(2026, 8, 14));

type Answer = { status: number; body: any };

const roots: string[] = [];
afterEach(async () => { await Promise.all(roots.splice(0).map(removeTempDir)); });

function file(path: string, bytes: number): void {
  mkdirSync(join(path, ".."), { recursive: true });
  writeFileSync(path, Buffer.alloc(bytes, 7));
}

function workspace() {
  const home = mkdtempSync(join(tmpdir(), "dusk-bot-files-"));
  roots.push(home);
  const dataDir = join(home, "data"), scratch = join(home, "scratch"), outside = join(home, "outside");
  const chats = join(dataDir, "task-workspaces"), own = join(dataDir, "workspaces");

  file(join(chats, "pepper", "big", "service", "build.bin"), 256 * KB);
  file(join(chats, "pepper", "big", "target", "out.bin"), 128 * KB);
  file(join(chats, "pepper", "big", "deps.bin"), 64 * KB);
  file(join(chats, "pepper", "big", "notes.txt"), 8 * KB);
  file(join(chats, "pepper", "big", "todo.txt"), 4 * KB);
  file(join(chats, "pepper", "small", "draft.txt"), 16 * KB);
  file(join(chats, "pepper", "gone", "leftover.bin"), 32 * KB);
  utimesSync(join(chats, "pepper", "gone"), FOLDER_CHANGED, FOLDER_CHANGED);
  file(join(own, "pepper", "MEMORY.md"), 4 * KB);
  file(join(chats, "basil", "only", "report.bin"), 48 * KB);
  file(join(own, "basil", "MEMORY.md"), 4 * KB);
  file(join(chats, "removed", "old", "dump.bin"), 24 * KB);
  file(join(dataDir, "bots.json"), 1 * KB);
  file(join(scratch, "pepper", "big", "probe.log"), 12 * KB);
  file(join(outside, "keep.txt"), 4 * KB);

  const working = new Set<string>();
  const storedRoomFolders: Array<string | null | undefined> = [undefined, null, join(own, "pepper"), join(home, "picked")];
  const titles: Record<string, string> = { "pepper/big": "Port the billing service", "pepper/small": "Weekly digest", "basil/only": "Compare libraries" };
  const route = createBotFilesRoutes({
    dataDir,
    scratchRoot: scratch,
    bots: () => [{ id: "pepper", name: "Pepper" }, { id: "basil", name: "Basil" }, { id: "idle", name: "Idle" }],
    storedRoomFolders: () => storedRoomFolders,
    chatOwning: (botId, chatId) => {
      const title = titles[`${botId}/${chatId}`];
      return title ? { title, lastUsedAt: LAST_USED, folderInUse: working.has(`${botId}/${chatId}`) } : null;
    },
  });
  const call = async (method: string, path: string, auth: RequestAuth = OWNER): Promise<Answer | typeof PASS> => {
    let answer: Answer | null = null;
    const result = await route({
      method, path, auth, res: { setHeader() {} } as unknown as ServerResponse,
      json: (_res: ServerResponse, status: number, body: unknown) => { answer = { status, body }; },
    } as unknown as RouteContext);
    return result === PASS ? PASS : answer!;
  };
  const list = async () => (await call("GET", "/api/storage/bot-files") as Answer).body as BotFilesReport;
  const clean = (bot: string, chat: string, auth?: RequestAuth) => call("DELETE", `/api/storage/bot-files/${bot}/${chat}`, auth) as Promise<Answer>;
  const everyPath = () => (readdirSync(home, { recursive: true }) as string[]).sort();
  return { home, dataDir, chats, own, outside, working, storedRoomFolders, call, list, clean, everyPath };
}

describe("the bots' files listing", () => {
  it("passes other storage paths on", async () => {
    const w = workspace();
    expect(await w.call("GET", "/api/storage")).toBe(PASS);
    expect(await w.call("POST", "/api/storage/clean")).toBe(PASS);
    expect(await w.call("GET", "/api/storage/bot-files-archive")).toBe(PASS);
  });

  it("lists each bot's chat folders and own folder, biggest first", async () => {
    const w = workspace();
    const report = await w.list();

    expect(report.measuring).toBe(false);
    expect(report.folder).toBe(w.chats);
    expect(report.bots.map((bot) => [bot.botId, bot.name])).toEqual([["pepper", "Pepper"], ["basil", "Basil"], ["removed", undefined]]);
    expect(report.scratchBytes).toBeGreaterThanOrEqual(12 * KB);

    const pepper = report.bots[0]!;
    expect(pepper.chats.map((chat) => chat.chatId)).toEqual(["big", "gone", "small"]);
    expect(pepper.chats.map((chat) => chat.title)).toEqual(["Port the billing service", undefined, "Weekly digest"]);
    expect(pepper.chats.map((chat) => chat.lastUsedAt)).toEqual([LAST_USED, FOLDER_CHANGED.getTime(), LAST_USED]);
    expect(pepper.ownFolder?.path).toBe(join(w.own, "pepper"));
    expect(pepper.ownFolder?.bytes).toBeGreaterThanOrEqual(4 * KB);

    const big = pepper.chats[0]!.contents!;
    expect(big.items.map((item) => [item.name, item.folder])).toEqual([["service", true], ["target", true], ["deps.bin", false]]);
    expect(big.items[0]!.bytes).toBeGreaterThanOrEqual(256 * KB);
    expect(big.otherCount).toBe(2);
    expect(big.otherBytes).toBeGreaterThanOrEqual(12 * KB);
    expect(big.bytes).toBe(big.items.reduce((sum, item) => sum + item.bytes, 0) + big.otherBytes);
    expect(big.bytes).toBeGreaterThanOrEqual(460 * KB);
    expect(big.bytes).toBeLessThan(600 * KB);
  });

  it("measures a link by itself, never what it points at", async () => {
    const w = workspace();
    file(join(w.outside, "huge.bin"), 512 * KB);
    symlinkSync(w.outside, join(w.chats, "pepper", "small", "shortcut"), "junction");

    const small = (await w.list()).bots[0]!.chats.find((chat) => chat.chatId === "small")!;
    expect(small.contents!.bytes).toBeLessThan(64 * KB);
  });

  it("answers only an owner or admin", async () => {
    const w = workspace();
    expect(await w.call("GET", "/api/storage/bot-files", BOT_SHELL)).toMatchObject({ status: 403 });
    expect(await w.call("POST", "/api/storage/bot-files")).toMatchObject({ status: 405 });
  });
});

describe("cleaning up a chat's work folder", () => {
  it("deletes that chat's folder and nothing else, and says what it freed", async () => {
    const w = workspace();
    symlinkSync(w.outside, join(w.chats, "pepper", "big", "shortcut"), "junction");
    const before = w.everyPath();
    const listedBytes = (await w.list()).bots[0]!.chats[0]!.contents!.bytes;

    const cleaned = await w.clean("pepper", "big");

    expect(cleaned).toEqual({ status: 200, body: { freedBytes: listedBytes } });
    expect(existsSync(join(w.chats, "pepper", "big"))).toBe(false);
    const inChat = join("data", "task-workspaces", "pepper", "big");
    expect(w.everyPath()).toEqual(before.filter((path) => path !== inChat && !path.startsWith(inChat + "/") && !path.startsWith(inChat + "\\")));
    expect(readFileSync(join(w.outside, "keep.txt")).length).toBe(4 * KB);

    const after = await w.list();
    expect(after.bots.find((bot) => bot.botId === "pepper")!.chats.map((chat) => chat.chatId)).toEqual(["gone", "small"]);
  });

  it("removes the skill links in a chat folder and leaves the skills they point at", async () => {
    const w = workspace();
    const skill = join(w.outside, "pdf"), chat = join(w.chats, "pepper", "small");
    file(join(skill, "SKILL.md"), 96 * KB);
    file(join(skill, "scripts", "run.sh"), 4 * KB);
    syncImportedSkillLinks("pepper", chat, [{ name: "pdf", description: "Reads PDFs.", folder: skill, file: join(skill, "SKILL.md") }]);
    const links = [".claude", ".agents", ".grok"].map((engine) => join(chat, engine, "skills", "pdf"));
    expect(links.map((link) => lstatSync(link).isSymbolicLink())).toEqual([true, true, true]);
    expect(readFileSync(join(links[0]!, "SKILL.md")).length).toBe(96 * KB);
    const outsideBefore = (readdirSync(w.outside, { recursive: true }) as string[]).sort();

    const cleaned = await w.clean("pepper", "small");

    expect(cleaned.status).toBe(200);
    expect(cleaned.body.freedBytes).toBeGreaterThanOrEqual(16 * KB);
    expect(cleaned.body.freedBytes).toBeLessThan(64 * KB);
    expect(links.map((link) => lstatSync(link, { throwIfNoEntry: false }))).toEqual([undefined, undefined, undefined]);
    expect(existsSync(chat)).toBe(false);
    expect((readdirSync(w.outside, { recursive: true }) as string[]).sort()).toEqual(outsideBefore);
    expect(readFileSync(join(skill, "SKILL.md")).length).toBe(96 * KB);
    expect(readFileSync(join(skill, "scripts", "run.sh")).length).toBe(4 * KB);
  });

  it("frees the folder a deleted chat left behind", async () => {
    const w = workspace();
    expect(await w.clean("pepper", "gone")).toMatchObject({ status: 200 });
    expect(existsSync(join(w.chats, "pepper", "gone"))).toBe(false);
    expect(existsSync(join(w.chats, "pepper", "small", "draft.txt"))).toBe(true);
  });

  it("refuses, and leaves every file in place, for anything that is not an idle chat's own folder", async () => {
    const w = workspace();
    symlinkSync(w.outside, join(w.chats, "pepper", "linked"), "junction");
    symlinkSync(join(w.own, "basil"), join(w.chats, "pepper", "memory"), "junction");
    symlinkSync(join(w.chats, "basil"), join(w.chats, "alias"), "junction");
    w.working.add("pepper/small");
    const before = w.everyPath();

    expect(await w.clean("pepper", "small")).toMatchObject({ status: 409, body: { code: "working" } });
    expect(await w.clean("pepper", "linked")).toMatchObject({ status: 409, body: { code: "linked" } });
    expect(await w.clean("pepper", "memory")).toMatchObject({ status: 409, body: { code: "linked" } });
    expect(await w.clean("alias", "only")).toMatchObject({ status: 409, body: { code: "linked" } });
    expect(await w.clean("pepper", "never-made")).toMatchObject({ status: 404, body: { code: "missing" } });
    expect(await w.clean("nobody", "big")).toMatchObject({ status: 404, body: { code: "missing" } });
    expect(await w.clean("..", "workspaces")).toMatchObject({ status: 400, body: { code: "invalid" } });
    expect(await w.clean("pepper", "..")).toMatchObject({ status: 400, body: { code: "invalid" } });
    expect(await w.clean("pepper", "big%2F..%2F..")).toMatchObject({ status: 400, body: { code: "invalid" } });
    expect(await w.clean("pepper", "big/service")).toMatchObject({ status: 400, body: { code: "invalid" } });
    expect(await w.call("DELETE", "/api/storage/bot-files/pepper")).toMatchObject({ status: 400, body: { code: "invalid" } });
    expect(await w.call("DELETE", "/api/storage/bot-files")).toMatchObject({ status: 405 });
    expect(await w.call("POST", "/api/storage/bot-files/pepper/big")).toMatchObject({ status: 405 });
    expect(await w.clean("pepper", "big", BOT_SHELL)).toMatchObject({ status: 403 });

    expect(w.everyPath()).toEqual(before);
  });

  it("lists a folder a room works in without offering it, and refuses to delete it", async () => {
    const w = workspace();
    w.storedRoomFolders.push(join(w.chats, "pepper", "big"), join("/another/computer/.duskbot", "task-workspaces", "removed", "old", "site"), join(w.chats, "pepper", "small-archive"));
    const before = w.everyPath();

    const chats = (await w.list()).bots.flatMap((bot) => bot.chats.map((chat) => [`${bot.botId}/${chat.chatId}`, chat.room]));
    expect(chats).toEqual([["pepper/big", true], ["pepper/gone", undefined], ["pepper/small", undefined], ["basil/only", undefined], ["removed/old", true]]);

    expect(await w.clean("pepper", "big")).toMatchObject({ status: 409, body: { code: "room" } });
    expect(await w.clean("removed", "old")).toMatchObject({ status: 409, body: { code: "room" } });
    expect(w.everyPath()).toEqual(before);
    expect(await w.clean("pepper", "small")).toMatchObject({ status: 200 });
  });

  it("refuses when the chats' folder itself is a link", async () => {
    const w = workspace();
    const elsewhere = join(w.home, "elsewhere");
    file(join(elsewhere, "pepper", "big", "precious.bin"), 8 * KB);
    const dataDir = join(w.home, "second");
    mkdirSync(dataDir);
    symlinkSync(elsewhere, join(dataDir, "task-workspaces"), "junction");
    const route = createBotFilesRoutes({ dataDir, scratchRoot: join(w.home, "scratch"), bots: () => [], storedRoomFolders: () => [], chatOwning: () => null });
    let answer: Answer | null = null;

    await route({
      method: "DELETE", path: "/api/storage/bot-files/pepper/big", auth: OWNER, res: { setHeader() {} } as unknown as ServerResponse,
      json: (_res: ServerResponse, status: number, body: unknown) => { answer = { status, body }; },
    } as unknown as RouteContext);

    expect(answer).toMatchObject({ status: 409, body: { code: "linked" } });
    expect(existsSync(join(elsewhere, "pepper", "big", "precious.bin"))).toBe(true);
  });
});
