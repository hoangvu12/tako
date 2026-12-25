import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vite-plus/test";

import { MOVE_BOT_FIELDS, moveKindsRoute, type MoveKindsDeps } from "./cloud-send-kinds.ts";
import { chiefLevel } from "./chief-level.ts";
import { DATA_DIR } from "./config.ts";
import type { ModelSelection } from "./contracts.ts";
import { defaultBotPatchRefusal, ensureDefaultBot } from "./default-bot.ts";
import * as mdb from "./message-db.ts";
import { Store, type BotRecord } from "./store.ts";
import { createBrief } from "./host/brief.ts";

const selection = (): ModelSelection => ({ instanceId: "claude", model: "claude-sonnet-5" });
const placeTakos = (store: Store) => store.bots.filter((bot) => bot.defaultBot);
const intros = (store: Store, bot: BotRecord) => (bot.tasks ?? []).flatMap((task) => store.messagesFor(task.threadId)).filter((message) => message.helperIntro);
const boot = (store: Store) => ensureDefaultBot(store, { dataDir: DATA_DIR });
/** Who the daily brief comes from, as the server picks it. */
const briefChief = (store: Store) => createBrief({ store, dataDir: DATA_DIR, watching: () => true, mainThread: (id) => store.bot(id)?.threadId,
  threadBusy: () => false, notify: () => {}, runs: () => [], needsYou: () => [], engineName: () => "Claude", timeZone: () => "UTC", language: () => undefined, session: async () => null,
  failRun: () => {}, keep: () => {}, items: () => null }).chief();
/** A new install from before Tako was marked: its first bot was Tako in silver, made its Chief. */
function seededBefore(store: Store): BotRecord {
  const seeded = store.createBot({ name: "tako", color: "silver" });
  store.setChiefOfStaff(seeded.id);
  return seeded;
}

describe("Tako, the person's helper", () => {
  beforeEach(() => rmSync(DATA_DIR, { recursive: true, force: true }));

  it("leaves an existing install's Tako and every other bot as they were on update, and makes no tako beside them", () => {
    const store = new Store(selection);
    const helper = store.createBot({ name: "Tako", color: "chrome" });
    store.setChiefOfStaff(helper.id);
    store.patchBot(helper.id, { defaultBot: {} });
    const named = ["Writer", "Researcher", "Tako", "Tako"].map((name) => store.createBot({ name }));
    const before = store.bots.map((bot) => [bot.id, bot.name]);
    const helperIntro = store.messagesFor(helper.threadId).map((message) => message.text);
    expect(boot(store)?.id).toBe(helper.id);
    const restarted = new Store(selection);
    expect(boot(restarted)?.id).toBe(helper.id);
    expect(restarted.bots.map((bot) => [bot.id, bot.name])).toEqual(before);
    expect(restarted.messagesFor(helper.threadId).map((message) => message.text)).toEqual(helperIntro);
    expect(named.map((bot) => restarted.bot(bot.id)?.defaultBot)).toEqual([undefined, undefined, undefined, undefined]);
  });

  it("gives a fresh install one Tako, its Chief, in chrome, introduced once", () => {
    const store = new Store(selection);
    store.seedIfEmpty();
    boot(store);
    boot(store);
    const again = new Store(selection);
    again.seedIfEmpty();
    boot(again);
    expect(again.bots).toHaveLength(1);
    const milo = placeTakos(again)[0]!;
    expect(milo).toMatchObject({ name: "tako", color: "chrome", chiefOfStaff: true, defaultBot: {} });
    expect(intros(again, milo)).toHaveLength(1);
  });

  it("gives an existing install without one a Tako once on update, beside its Chief, which stays exactly as it was", () => {
    const store = new Store(selection);
    const chief = store.createBot({ name: "Pixel" });
    store.setChiefOfStaff(chief.id);
    store.createBot({ name: "Writer", title: "Writer", soul: "Write." });
    const before = structuredClone(store.bot(chief.id));
    const milo = boot(store)!;
    expect(milo).toMatchObject({ name: "tako", color: "chrome", defaultBot: {} });
    expect(milo.chiefOfStaff).toBeFalsy();
    expect(chiefLevel(milo)).toBe(true);
    expect(store.bot(chief.id)).toEqual(before);
    expect(intros(store, milo)).toHaveLength(1);
    const restarted = new Store(selection);
    boot(restarted);
    expect(placeTakos(restarted).map((bot) => bot.id)).toEqual([milo.id]);
    expect(restarted.bots).toHaveLength(3);
    expect(restarted.bots.filter((bot) => bot.chiefOfStaff).map((bot) => bot.id)).toEqual([chief.id]);
  });

  it("adopts a new install's renamed Tako with its history instead of making another, and puts the intro at the end of its open chat, never a new one", () => {
    const store = new Store(selection);
    const seeded = seededBefore(store);
    const first = seeded.threadId;
    store.appendMessage(first, { role: "user", kind: "text", text: "Book my flights." });
    store.patchBot(seeded.id, { name: "Jarvis" });
    const history = store.messagesFor(first).map((message) => message.id);
    store.createBot({ name: "Writer" });
    const adopted = boot(store)!;
    expect(adopted.id).toBe(seeded.id);
    expect(adopted).toMatchObject({ name: "Jarvis", color: "chrome", chiefOfStaff: true, defaultBot: {} });
    expect(store.bots).toHaveLength(2);
    expect(history).toHaveLength(2);
    expect(store.messagesFor(first).map((message) => message.id).slice(0, 2)).toEqual(history);
    expect(adopted.threadId).toBe(first);
    expect(adopted.tasks).toHaveLength(1);
    expect(store.messagesFor(first).map((message) => Boolean(message.helperIntro))).toEqual([false, false, true]);
    boot(new Store(selection));
    expect(intros(new Store(selection), new Store(selection).bot(seeded.id)!)).toHaveLength(1);
  });

  it("keeps the colour the person gave an adopted Tako", () => {
    const store = new Store(selection);
    const seeded = seededBefore(store);
    store.patchBot(seeded.id, { color: "blue" });
    expect(boot(store)).toMatchObject({ id: seeded.id, color: "blue" });
  });

  it("makes Tako the Chief of a place that has none, so the brief has someone to come from", () => {
    const store = new Store(selection);
    store.createBot({ name: "Pixel" });
    const milo = boot(store)!;
    expect(store.bot(milo.id)?.chiefOfStaff).toBe(true);
    expect(briefChief(store)?.id).toBe(milo.id);
    expect(intros(store, milo)[0]?.text).toBe("Hi! I'm tako. Hand me one real job and I'll get it done. What should we start with?");
  });

  it("makes an adopted Tako the Chief when its place has none left", () => {
    const store = new Store(selection);
    const seeded = seededBefore(store);
    store.setChiefOfStaff(null);
    expect(store.bot(seeded.id)?.chiefOfStaff).toBeFalsy();
    expect(boot(store)?.id).toBe(seeded.id);
    expect(store.bot(seeded.id)?.chiefOfStaff).toBe(true);
    expect(briefChief(store)?.id).toBe(seeded.id);
  });

  it("leaves a place's own Chief as the Chief, and the brief comes from Tako, which says so", () => {
    const store = new Store(selection);
    const chief = store.createBot({ name: "Clive" });
    store.setChiefOfStaff(chief.id);
    const milo = boot(store)!;
    expect(store.bot(milo.id)?.chiefOfStaff).toBeFalsy();
    expect(briefChief(store)?.id).toBe(milo.id);
    expect(intros(store, milo)[0]?.text).toContain("your helper for everything here");
    expect(intros(store, milo)[0]?.text).toContain("keep an eye on your day");
    expect(intros(store, milo)[0]?.text).not.toContain("Chief of Staff");
  });

  it("keeps a Tako Chief hidden from the sidebar working as the Chief", () => {
    const store = new Store(selection);
    const milo = boot(store)!;
    store.patchBot(milo.id, { sidebarHidden: true });
    const restarted = new Store(selection);
    boot(restarted);
    expect(restarted.bot(milo.id)).toMatchObject({ chiefOfStaff: true, sidebarHidden: true });
    expect(briefChief(restarted)?.id).toBe(milo.id);
  });

  it("knows a renamed Tako by its mark: no second one on update, Chief tools kept", () => {
    const store = new Store(selection);
    store.createBot({ name: "Writer" });
    const chief = store.createBot({ name: "Clive" });
    store.setChiefOfStaff(chief.id);
    const milo = boot(store)!;
    store.patchBot(milo.id, { name: "Jarvis", color: "blue" });
    const restarted = new Store(selection);
    boot(restarted);
    expect(placeTakos(restarted).map((bot) => [bot.id, bot.name])).toEqual([[milo.id, "Jarvis"]]);
    expect(chiefLevel(restarted.bot(milo.id))).toBe(true);
    expect(restarted.bots).toHaveLength(3);
  });

  it("introduces itself once: not again after the asks were answered or dismissed, nor after a restart", () => {
    const store = new Store(selection);
    const milo = boot(store)!;
    const [intro] = intros(store, milo);
    expect(intro?.card?.options).toHaveLength(3);
    store.appendMessage(milo.threadId, { role: "user", kind: "text", text: "What can you do?" });
    expect(store.messagesFor(milo.threadId).find((message) => message.id === intro!.id)?.card?.dismissed).toBe(true);
    for (let restart = 0; restart < 2; restart++) boot(new Store(selection));
    const after = new Store(selection);
    expect(intros(after, after.bot(milo.id)!)).toHaveLength(1);
  });

  it("never counts its intro as something that needs the person", () => {
    const store = new Store(selection);
    const milo = boot(store)!;
    expect(intros(store, milo)).toHaveLength(1);
    expect(mdb.attentionRows(0).filter((row) => row.kind === "options")).toEqual([]);
  });

  it("is hidden, kept while it is the Chief, and a hidden Tako is never made again", () => {
    const store = new Store(selection);
    const milo = boot(store)!;
    const other = store.createBot({ name: "Writer" });
    expect(() => store.deleteBot(milo.id)).toThrow("tako is your Chief of Staff. Make another bot the Chief of Staff first.");
    expect(store.bot(milo.id)).toBeTruthy();
    expect(defaultBotPatchRefusal(store.bot(milo.id), { hidden: true }, store.bots)).toMatch(/is your Chief of Staff/);
    expect(defaultBotPatchRefusal(other, { sidebarHidden: true })).toMatch(/Only your helper/);
    expect(defaultBotPatchRefusal(milo, { sidebarHidden: "yes" })).toBe("sidebarHidden must be true or false");
    expect(defaultBotPatchRefusal(milo, { sidebarHidden: true })).toBeNull();
    store.patchBot(milo.id, { sidebarHidden: true });
    const restarted = new Store(selection);
    boot(restarted);
    expect(placeTakos(restarted).map((bot) => [bot.id, bot.sidebarHidden])).toEqual([[milo.id, true]]);
    restarted.patchBot(milo.id, { sidebarHidden: false });
    expect(new Store(selection).bot(milo.id)?.sidebarHidden).toBe(false);
  });

  it("is deleted or archived like any bot once another bot is the Chief, and never made again", () => {
    const store = new Store(selection);
    const milo = boot(store)!;
    expect(() => store.deleteBot(milo.id)).toThrow(/Chief of Staff/);
    const writer = store.createBot({ name: "Writer" });
    store.setChiefOfStaff(writer.id);
    const freed = store.bot(milo.id)!;
    expect(freed.chiefOfStaff).toBeFalsy();
    expect(defaultBotPatchRefusal(freed, { hidden: true }, store.bots)).toBeNull();
    expect(store.deleteBot(milo.id)).toBe(true);
    expect(boot(store)).toBeNull();
    expect(store.bots.map((bot) => bot.id)).toEqual([writer.id]);
  });

  it("stays while it is the place's only bot", () => {
    const store = new Store(selection);
    const milo = boot(store)!;
    store.patchBot(milo.id, { chiefOfStaff: false });
    const alone = store.bot(milo.id)!;
    expect(() => store.deleteBot(milo.id)).toThrow("tako is your only bot. Make another bot first, or choose Hide in its menu to take it off the sidebar.");
    expect(defaultBotPatchRefusal(alone, { hidden: true }, store.bots)).toMatch(/is your only bot/);
    const archived = store.createBot({ name: "Old" });
    store.patchBot(archived.id, { hidden: true });
    expect(() => store.deleteBot(milo.id)).toThrow(/is your only bot/);
  });

  it("is never made twice for one place, even once its mark is gone", () => {
    const store = new Store(selection);
    const milo = boot(store)!;
    store.patchBot(milo.id, { defaultBot: undefined });
    expect(boot(store)).toBeNull();
    expect(store.bots).toHaveLength(1);
  });

  it("keeps the oldest when two are marked", () => {
    const store = new Store(selection);
    const first = boot(store)!;
    const second = store.createBot({ name: "Tako 2" });
    store.patchBot(second.id, { defaultBot: {} });
    expect(boot(store)?.id).toBe(first.id);
    expect(placeTakos(store).map((bot) => bot.id)).toEqual([first.id]);
  });

  describe("moves", () => {
    const OWNER = { person: "p_owner0000000000000000", name: "Amit" };
    const deps = (store: Store): MoveKindsDeps => ({ dataDir: DATA_DIR, store, routines: () => null, calls: () => null, webhooks: () => null,
      instanceExists: () => true, owner: () => OWNER, ownRoutine: () => {} } as unknown as MoveKindsDeps);
    async function arrive(store: Store, id: string, record: Record<string, unknown>) {
      let status = 0;
      await moveKindsRoute(deps(store), { path: "/api/cloud-send/kind", method: "PUT", url: new URL("http://127.0.0.1/api/cloud-send/kind"), auth: {} as never, req: {} as never,
        res: { setHeader() {} } as never, json: ((_res: unknown, code: number) => { status = code; }) as never,
        readBody: (async () => ({ v: 1, key: `bot:${id}`, dataDir: "/Users/amit/.tako", record })) as never });
      return status;
    }
    const fields = (bot: Record<string, unknown>) => Object.fromEntries(MOVE_BOT_FIELDS.map((name) => [name, bot[name] ?? null]));

    it("leaves My Cloud exactly one Tako when this computer's arrives: My Cloud's unused one is archived, whatever order the Chief comes in", async () => {
      const cloud = new Store(selection);
      cloud.seedIfEmpty();
      boot(cloud);
      const starter = placeTakos(cloud)[0]!;
      const arrivingMilo = cloud.createBot({ name: "Tako" }, { id: "desk-milo-000001", seedMessages: false });
      expect(await arrive(cloud, arrivingMilo.id, fields({ defaultBot: {}, sidebarHidden: true, welcomed: true }))).toBe(200);
      expect(placeTakos(cloud).map((bot) => bot.id)).toEqual([arrivingMilo.id]);
      expect(cloud.bot(arrivingMilo.id)).toMatchObject({ sidebarHidden: true, welcomed: true });
      expect(cloud.bot(starter.id)).toMatchObject({ chiefOfStaff: true });
      expect(cloud.bot(starter.id)?.hidden).toBeFalsy();
      const pixel = cloud.createBot({ name: "Pixel" }, { id: "desk-chief-00001", seedMessages: false });
      expect(await arrive(cloud, pixel.id, fields({ chiefOfStaff: true }))).toBe(200);
      expect(cloud.bot(starter.id)).toMatchObject({ hidden: true });
      expect(cloud.bot(starter.id)?.defaultBot).toBeUndefined();
      expect(cloud.bots.filter((bot) => bot.chiefOfStaff).map((bot) => bot.id)).toEqual([pixel.id]);
      expect(placeTakos(cloud).map((bot) => bot.id)).toEqual([arrivingMilo.id]);
    });

    it("still makes one Tako on My Cloud when this computer's arrives renamed and with its own picture", async () => {
      const cloud = new Store(selection);
      cloud.seedIfEmpty();
      boot(cloud);
      const starter = placeTakos(cloud)[0]!;
      cloud.patchBot(starter.id, { name: "Starter" });
      const arriving = cloud.createBot({ name: "Jarvis" }, { id: "desk-milo-000003", seedMessages: false });
      cloud.patchBot(arriving.id, { avatarUrl: "/api/attachments/jarvis.png", avatarCrop: "circle" });
      expect(await arrive(cloud, arriving.id, fields({ defaultBot: {}, welcomed: true }))).toBe(200);
      expect(placeTakos(cloud).map((bot) => [bot.id, bot.name, bot.avatarUrl])).toEqual([[arriving.id, "Jarvis", "/api/attachments/jarvis.png"]]);
      expect(cloud.bot(starter.id)?.defaultBot).toBeUndefined();
    });

    it("keeps a My Cloud Tako someone already used as an ordinary bot", async () => {
      const cloud = new Store(selection);
      const theirs = boot(cloud)!;
      cloud.appendMessage(theirs.threadId, { role: "user", kind: "text", text: "Hi" });
      const arriving = cloud.createBot({ name: "Tako" }, { id: "desk-milo-000002", seedMessages: false });
      expect(await arrive(cloud, arriving.id, fields({ defaultBot: {} }))).toBe(200);
      expect(placeTakos(cloud).map((bot) => bot.id)).toEqual([arriving.id]);
      expect(cloud.bot(theirs.id)?.hidden).toBeFalsy();
    });

    it("comes home to exactly the one Tako My Cloud had, and makes none", () => {
      const cloud = new Store(selection);
      cloud.seedIfEmpty();
      const takoOnCloud = boot(cloud)!;
      cloud.patchBot(takoOnCloud.id, { name: "Jarvis", sidebarHidden: true });
      const backup = readFileSync(join(DATA_DIR, "bots.json"), "utf8");
      for (const file of ["bots.json", "default-bot.json"]) rmSync(join(DATA_DIR, file), { force: true });
      const desk = new Store(selection);
      desk.seedIfEmpty();
      boot(desk);
      rmSync(join(DATA_DIR, "bots.json"));
      writeFileSync(join(DATA_DIR, "bots.json"), backup);
      const home = new Store(selection);
      home.seedIfEmpty();
      boot(home);
      expect(home.bots.map((bot) => bot.id)).toEqual([takoOnCloud.id]);
      expect(placeTakos(home)[0]).toMatchObject({ name: "Jarvis", sidebarHidden: true });
    });
  });
});
