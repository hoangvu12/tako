import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { join } from "node:path";
import { beforeEach, expect, it } from "vite-plus/test";

import { sentTitle, type SentThings } from "../../../packages/shared/sent-things.ts";
import { ATTACHMENTS_DIR } from "../attachments.ts";
import { BotDocuments } from "../bot-documents.ts";
import { DATA_DIR } from "../config.ts";
import { closeMessageDb, conversationsDb } from "../message-db.ts";
import { sentThingsRoutes } from "../routes/sent-things.ts";
import { PASS, type RouteContext } from "../routes/table.ts";
import { Store, type Message } from "../store.ts";
import { createLibrary } from "./library.ts";

const HOUR = 3_600_000, NOW = Date.UTC(2026, 11, 29, 12);

beforeEach(() => {
  closeMessageDb();
  rmSync(DATA_DIR, { recursive: true, force: true });
  mkdirSync(ATTACHMENTS_DIR, { recursive: true });
});

function garden() {
  const store = new Store(() => ({ instanceId: "claude", model: "claude-sonnet-5" }));
  const bot = store.createBot({ name: "Nova", modelSelection: { instanceId: "claude", model: "claude-sonnet-5" } });
  const documents = new BotDocuments(join(DATA_DIR, "bot-documents"));
  let changes = 0;
  const pagesRead: string[] = [], titles = new Map<string, string>();
  const pages = { get: async (url: unknown) => { pagesRead.push(String(url)); return null; }, knownTitles: async () => (url: string) => titles.get(url) };
  const route = sentThingsRoutes({ library: createLibrary({ db: conversationsDb, store, documents, pages, changed: () => { changes += 1; } }), bot: (id) => store.bot(id) });
  const call = async (method: string, path: string, body?: unknown) => {
    let answer = { status: 0, body: undefined as unknown };
    const url = new URL(`http://x/api/bots/${bot.id}/sent${path}`);
    const out = await route({
      req: {} as IncomingMessage, res: {} as ServerResponse, url, path: url.pathname, method, auth: {} as RouteContext["auth"],
      json: (_res, status, payload) => { answer = { status, body: payload }; }, readBody: (async () => body) as unknown as RouteContext["readBody"],
    });
    expect(out).not.toBe(PASS);
    return answer;
  };
  const stored = (name: string, content: string) => {
    const path = join(ATTACHMENTS_DIR, name);
    writeFileSync(path, content);
    return path;
  };
  return {
    store, bot, documents, call, stored, pagesRead, titles, changes: () => changes,
    say: (message: Partial<Message>, threadId = bot.threadId) => store.appendMessage(threadId, { role: "user", kind: "text", ...message }),
    sendsFile: (name: string, storedAs: string, content = name, at = NOW, threadId = bot.threadId) =>
      store.appendMessage(threadId, { role: "user", kind: "text", at, text: `<attached-${name.endsWith("jpg") ? "image" : "file"} path="${stored(storedAs, content)}" name="${name}" />` }),
    list: async (query = "") => (await call("GET", query)).body as SentThings,
  };
}

const names = ({ things }: Pick<SentThings, "things">) => things.map(sentTitle);

it("finds what both sent in every chat of the bot, newest first, and one kind at a time", async () => {
  const { bot, store, documents, stored, say, sendsFile, list } = garden();
  expect(await list()).toEqual({ pinned: [], things: [], hasMore: false, isEmpty: true });
  sendsFile("Balcony.jpg", "a-1.jpg", "balcony", NOW - 90 * 24 * HOUR);
  const other = store.createTask(bot.id, "Seeds")!;
  sendsFile("Seed list.xlsx", "a-2.xlsx", "seeds", NOW - 2 * HOUR, other.threadId);
  say({ role: "bot", at: NOW - HOUR, text: "Here it is.", attachments: [{ kind: "file", path: stored("a-3.mp4", "film"), mime: "video/mp4", name: "Greenhouse.mp4" }] });
  say({ role: "bot", at: NOW, text: "The [soil test](files/Soil%20test.pdf) and [a page about soil](https://slowgarden.example/soil)." });
  say({ text: "nothing to keep" });
  const made = documents.create(bot.id, { title: "Garden plan", kind: "html", content: "<h1>Beds</h1>" }, "bot");
  expect(made.ok).toBe(true);

  const all = await list();
  expect(names(all)).toEqual(expect.arrayContaining(["Garden plan", "Soil test.pdf", "Greenhouse.mp4", "Seed list.xlsx", "Balcony.jpg"]));
  expect(all.things.slice(-4).map(({ by, kind }) => [by, kind])).toEqual([["bot", "file"], ["bot", "video"], ["person", "file"], ["person", "picture"]]);
  expect(names(await list("?filter=media"))).toEqual(["Greenhouse.mp4", "Balcony.jpg"]);
  expect(names(await list("?filter=pages"))).toEqual(["Garden plan"]);
  expect(names(await list("?filter=files"))).toEqual(["Soil test.pdf", "Seed list.xlsx"]);
  expect(names(await list("?q=SEED"))).toEqual(["Seed list.xlsx"]);
  expect(await list("?limit=1")).toMatchObject({ hasMore: true, things: [{ kind: "document" }] });
});

it("shows a file sent twice once, where it was sent last", async () => {
  const { sendsFile, list } = garden();
  sendsFile("Soil test.pdf", "b-1.pdf", "same", NOW - HOUR);
  const last = sendsFile("Soil test.pdf", "b-2.pdf", "same", NOW);
  sendsFile("Soil test.pdf", "b-3.pdf", "another", NOW - 2 * HOUR);
  expect((await list()).things.map(({ at }) => at)).toEqual([NOW, NOW - 2 * HOUR]);
  expect((await list()).things[0]!.place).toEqual({ threadId: expect.any(String), messageId: last.id, part: 0 });
});

it("leaves out what the person deleted from the chat, and what stood before a cleared chat", async () => {
  const { store, bot, say, sendsFile, list } = garden();
  say({ text: "hello", at: NOW - 3 * HOUR });
  sendsFile("Balcony.jpg", "c-1.jpg", "balcony", NOW - 2 * HOUR);
  const photo = sendsFile("Seeds.jpg", "c-2.jpg", "seeds", NOW - HOUR);
  expect(names(await list())).toEqual(["Seeds.jpg", "Balcony.jpg"]);
  store.truncateFrom(bot.threadId, photo.id);
  expect(names(await list())).toEqual(["Balcony.jpg"]);
  say({ role: "bot", kind: "compaction", at: NOW, compaction: { summary: "", firstKeptId: "", foldedThroughId: "", tokensBefore: 0, by: "person", cleared: true } });
  expect((await list()).isEmpty).toBe(true);
});

it("keeps a pin on the message or the document, and takes it off everywhere the thing was sent", async () => {
  const { bot, documents, call, sendsFile, list, changes } = garden();
  const first = sendsFile("Soil test.pdf", "d-1.pdf", "same", NOW - HOUR);
  sendsFile("Balcony.jpg", "d-2.jpg", "balcony", NOW - 2 * HOUR);
  const pin = (pinned: boolean, place: object) => call("PUT", "/pin", { pinned, ...place });
  const made = documents.create(bot.id, { title: "Garden plan", kind: "html", content: "<h1>Beds</h1>" }, "bot");
  if (!made.ok) throw new Error(made.error);

  expect((await pin(true, { threadId: bot.threadId, messageId: first.id, part: 0 })).status).toBe(200);
  expect((await pin(true, { documentId: made.document.id })).status).toBe(200);
  const again = sendsFile("Soil test.pdf", "d-3.pdf", "same", NOW);
  const { pinned, things } = await list();
  expect(names({ things: pinned }).sort()).toEqual(["Garden plan", "Soil test.pdf"]);
  expect(names({ things })).toEqual(["Balcony.jpg"]);
  expect(names({ things: (await list("?filter=files")).pinned })).toEqual(["Soil test.pdf"]);

  const before = changes();
  expect((await pin(false, { threadId: bot.threadId, messageId: again.id, part: 0 })).status).toBe(200);
  expect(names({ things: (await list()).pinned })).toEqual(["Garden plan"]);
  expect(changes()).toBeGreaterThan(before);
  expect((await pin(true, { threadId: bot.threadId, messageId: "gone", part: 0 })).status).toBe(404);
  expect((await pin(true, {})).status).toBe(400);
});

it("holds the links a person sent and those the chat shows as cards, not the sources in a bot's sentences", async () => {
  const { say, list, titles, pagesRead } = garden();
  const links = async (query = "") => (await list(`?filter=links${query}`)).things.map((thing) => (thing.kind === "link" ? [thing.url, thing.title] : thing));
  say({ at: NOW - 5 * HOUR, text: "Look at https://cityplots.example/spring and www.slowgarden.example." });
  say({ role: "bot", at: NOW - 4 * HOUR, text: "Sow in March ([source](https://almanac.example/march))." });
  say({ role: "bot", at: NOW - 3 * HOUR, text: "- [Oak kit](https://beds.example/oak), $49\n- [Steel kit](https://beds.example/steel), $79" });
  say({ role: "bot", at: NOW - 2 * HOUR, text: "https://slowgarden.example/deep" });
  say({ at: NOW - HOUR, text: "this one again: https://beds.example/oak" });
  titles.set("https://slowgarden.example/deep", "How deep should a raised bed be?");

  expect(await links()).toEqual([
    ["https://beds.example/oak", "Oak kit"],
    ["https://slowgarden.example/deep", "How deep should a raised bed be?"],
    ["https://beds.example/steel", "Steel kit"],
    ["https://cityplots.example/spring", undefined],
    ["https://www.slowgarden.example", undefined],
  ]);
  expect(await links("&q=raised%20bed")).toEqual([["https://slowgarden.example/deep", "How deep should a raised bed be?"]]);
  expect(await links("&q=cityplots")).toEqual([["https://cityplots.example/spring", undefined]]);
  expect(pagesRead).toEqual(["https://slowgarden.example/deep", "https://beds.example/oak"]);
});

it("never opens a link that signs somebody in", async () => {
  const { say, list, pagesRead } = garden();
  say({ text: "https://shop.example/magic-link?token=abc" });
  expect((await list("?filter=links")).things).toHaveLength(1);
  expect(pagesRead).toEqual([]);
});

it("finds a bare address, a card of links and a pull request sent on its own", async () => {
  const { say, list } = garden();
  say({ at: NOW - 3 * HOUR, text: "is slowgarden.com still online?" });
  say({ role: "bot", kind: "widget", at: NOW - 2 * HOUR, text: "Oak kit: https://beds.example/oak", cards: { kind: "links", v: 1, sentAt: NOW, links: [{ id: "0", url: "https://beds.example/oak", page: { title: "Oak kit" } }] } });
  say({ role: "bot", at: NOW, text: "https://github.com/garden/beds/pull/12" });
  expect((await list("?filter=links")).things.map((thing) => (thing.kind === "link" ? thing.url : thing))).toEqual([
    "https://github.com/garden/beds/pull/12", "https://beds.example/oak", "https://slowgarden.com",
  ]);
});

it("keeps a pin when the message is edited, and when one of the chats it was sent in is deleted", async () => {
  const { store, bot, call, say, sendsFile, list } = garden();
  const isPinned = async () => (await list()).pinned.map((thing) => (thing.kind === "link" ? thing.url : thing.kind === "file" ? thing.name : ""));
  const asked = say({ text: "Is https://beds.example/oak any good?" });
  await call("PUT", "/pin", { pinned: true, threadId: bot.threadId, messageId: asked.id, part: 0 });
  store.branchMessage(bot.threadId, asked.id, "And how much is https://beds.example/oak now?");
  expect(await isPinned()).toEqual(["https://beds.example/oak"]);
  const { place } = (await list()).pinned[0]!;
  await call("PUT", "/pin", { pinned: false, ...place });
  expect(await isPinned()).toEqual([]);

  sendsFile("Soil test.pdf", "e-1.pdf", "same", NOW + HOUR);
  const other = store.createTask(bot.id, "Seeds")!;
  const newest = sendsFile("Soil test.pdf", "e-2.pdf", "same", NOW + 2 * HOUR, other.threadId);
  await call("PUT", "/pin", { pinned: true, threadId: other.threadId, messageId: newest.id, part: 0 });
  store.deleteTask(bot.id, other.threadId);
  expect(await isPinned()).toEqual(["Soil test.pdf"]);
});

it("tells an open Library when the chat is cleared", async () => {
  const { say, sendsFile, changes } = garden();
  sendsFile("Balcony.jpg", "f-1.jpg", "balcony");
  const before = changes();
  say({ role: "bot", kind: "compaction", compaction: { summary: "", firstKeptId: "", foldedThroughId: "", tokensBefore: 0, by: "person", cleared: true } });
  expect(changes()).toBeGreaterThan(before);
});

it("goes on past any number of things, and never takes a very long search for no search", async () => {
  const { sendsFile, list } = garden();
  for (let at = 0; at < 70; at++) sendsFile(`Photo ${at}.jpg`, `g-${at}.jpg`, `photo ${at}`, NOW + at);
  expect((await list("?limit=6000")).things).toHaveLength(70);
  expect((await list(`?q=${"long".repeat(100)}`)).things).toEqual([]);
});

it("follows the chat as it grows, and as an earlier message is edited", async () => {
  const { store, bot, sendsFile, list } = garden();
  sendsFile("Balcony.jpg", "h-1.jpg", "balcony", NOW);
  const seeds = sendsFile("Seeds.jpg", "h-2.jpg", "seeds", NOW + 1);
  expect(names(await list())).toEqual(["Seeds.jpg", "Balcony.jpg"]);
  sendsFile("Tulips.jpg", "h-3.jpg", "tulips", NOW + 2);
  expect(names(await list())).toEqual(["Tulips.jpg", "Seeds.jpg", "Balcony.jpg"]);
  store.branchMessage(bot.threadId, seeds.id, "never mind");
  expect(names(await list())).toEqual(["Balcony.jpg"]);
  sendsFile("Can.jpg", "h-4.jpg", "can", Date.now() + HOUR);
  expect(names(await list())).toEqual(["Can.jpg", "Balcony.jpg"]);
});

it("keeps a page and a link that were forwarded to the bot", async () => {
  const { say, list } = garden();
  const forwarded = { from: { botId: "quill", name: "Quill", color: "grey" }, by: "bot" } as const;
  say({ text: "", forwarded, app: { v: 1, source: "html", title: "Beans", doc: "d1", rev: 0, bytes: 9, border: true, network: { connect: [], resources: [] } } as unknown as Message["app"] });
  say({ text: "for later", forwarded: { ...forwarded, text: "https://slowgarden.example/deep" } });
  expect(await list()).toMatchObject({ things: expect.arrayContaining([
    expect.objectContaining({ kind: "page", title: "Beans" }), expect.objectContaining({ kind: "link", url: "https://slowgarden.example/deep" }),
  ]) });
});
