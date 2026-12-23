import { describe, expect, it } from "vite-plus/test";
import { BOT_PARTS, EMPTY, PICTURE_PART, itemKey } from "../desktop/cloud-send-parts.mjs";
import { botParts, cloudSendSummary, partHash, unused, type CloudSendSources } from "./cloud-send.ts";
import { keptBotIds } from "./routes/bots-create.ts";
import type { BotRecord } from "./store.ts";

const bot = (extra: Partial<BotRecord> = {}): BotRecord => ({
  id: "ember-0001", threadId: "thread-0001", name: "Ember", title: "", description: "", soul: "Be brief.", notifications: true, color: "blue",
  unread: false, modelSelection: { instanceId: "claude", model: "claude-sonnet-5" }, resumeCursors: {}, createdAt: 1, tasks: [{ threadId: "thread-0001" }],
  ...extra,
} as unknown as BotRecord);

const sources = (extra: Partial<CloudSendSources> = {}): CloudSendSources => ({
  appVersion: "0.1.117",
  bots: () => [bot()],
  greetingOnly: () => false,
  skills: () => [{ name: "weekly-summary", sha256: "a".repeat(64), enabled: true }],
  picture: () => new Uint8Array([1, 2, 3]),
  ...extra,
});

describe("what a server reports for Send to My Cloud", () => {
  it("hashes each part of a bot on its own, and says '-' for a part it has no value for", () => {
    const parts = botParts(bot(), () => null);
    expect(Object.keys(parts).sort()).toEqual([...Object.keys(BOT_PARTS), PICTURE_PART].sort());
    expect(parts[PICTURE_PART]).toBe(EMPTY);
    const changed = botParts(bot({ soul: "Be very brief." }), () => null);
    expect(Object.entries(changed).filter(([part, hash]) => parts[part] !== hash).map(([part]) => part)).toEqual(["soul"]);
    expect(botParts(bot({ voice: "" }), () => null).voice).toBe(parts.voice);
    expect(partHash(undefined)).toBe(EMPTY);
    expect(partHash({ a: null, b: [] })).toBe(EMPTY);
    expect(partHash({ b: 1, a: 2 })).toBe(partHash({ a: 2, b: 1 }));
    // A working folder is this computer's: it is not part of what is compared.
    expect(botParts(bot({ cwd: "/Users/amit/work" }), () => null)).toEqual(parts);
  });

  it("lists bots and their skills, without their text or a picture's bytes", () => {
    const summary = cloudSendSummary(sources({ bots: () => [bot({ avatarUrl: "/api/attachments/ember.png" })] }));
    expect(summary.items.map((item) => item.key)).toEqual([itemKey.bot("ember-0001"), itemKey.skill("ember-0001", "weekly-summary")]);
    const text = JSON.stringify(summary);
    for (const content of ["Be brief.", "AQID"]) expect(text).not.toContain(content);
  });

  it("leaves out a bot nobody has touched since it was made, so a fresh install's starter never lands beside My Cloud's own", () => {
    const starter = bot({ soul: "" });
    expect(unused(starter, 0, () => true)).toBe(true);
    expect(unused(starter, 0, () => false)).toBe(false);
    expect(unused(starter, 1, () => true)).toBe(false);
    expect(unused(bot({ soul: "", title: "Research" }), 0, () => true)).toBe(false);
    expect(cloudSendSummary(sources({ bots: () => [starter], greetingOnly: () => true, skills: () => [] })).items.some((item) => item.kind === "bot")).toBe(false);
  });

  it("moves the starter once its memory holds notes, so notes brought in from other AI apps reach My Cloud", () => {
    const starter = bot({ soul: "" });
    const remembers = (botId: string) => botId === starter.id;
    expect(unused(starter, 0, () => true, undefined, remembers)).toBe(false);
    const base = { bots: () => [starter], greetingOnly: () => true, skills: () => [] };
    expect(cloudSendSummary(sources({ ...base, remembers }), { move: true }).items.some((item) => item.kind === "bot" && item.id === starter.id)).toBe(true);
    expect(cloudSendSummary(sources({ ...base, remembers: () => false }), { move: true }).items.some((item) => item.kind === "bot")).toBe(false);
  });

  it("marks a move's bot the person wrote to, so only those make the move ask first", () => {
    const nova = bot({ soul: "Be brief." });
    const talked = (one: { id: string }) => one.id === nova.id;
    const bots = (summary: ReturnType<typeof cloudSendSummary>) => summary.items.filter((item) => item.kind === "bot");
    expect(bots(cloudSendSummary(sources({ bots: () => [nova], talked }), { move: true }))[0]).toMatchObject({ talked: true });
    expect(bots(cloudSendSummary(sources({ bots: () => [nova], talked: () => false }), { move: true }))[0]?.talked).toBeUndefined();
    expect(bots(cloudSendSummary(sources({ bots: () => [nova], talked })))[0]?.talked, "a send's summary says nothing of it").toBeUndefined();
  });
});

describe("a bot sent from the person's other computer keeps its id", () => {
  const store = { ownBot: (id: string) => (id === "taken-0001" ? ({} as BotRecord) : null), bot: () => null, botByThread: (id: string) => (id === "thread-taken" ? ({} as BotRecord) : null) };
  it("takes the server's own id form, only while nothing here uses it", () => {
    expect(keptBotIds({}, store)).toEqual({});
    expect(keptBotIds({ id: "ember-0001", threadId: "thread-0001" }, store)).toEqual({ id: "ember-0001", threadId: "thread-0001" });
    expect(keptBotIds({ id: "ember-0001" }, store)).toEqual({ id: "ember-0001" });
    expect(keptBotIds({ id: "taken-0001" }, store)).toEqual({ error: "a bot with this id already exists here" });
    expect(keptBotIds({ id: "ember-0001", threadId: "thread-taken" }, store)).toEqual({ error: "this conversation id is already used here" });
    expect(keptBotIds({ id: "ember-0001", threadId: "ember-0001" }, store)).toEqual({ error: "this conversation id is already used here" });
    for (const id of ["short", "../../etc/passwd", "x".repeat(129), 42]) expect(keptBotIds({ id }, store)).toHaveProperty("error");
    expect(keptBotIds({ threadId: "thread-0001" }, store)).toHaveProperty("error");
  });
});
