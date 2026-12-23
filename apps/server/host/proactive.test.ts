import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import type { ConnectedAccount } from "../../../packages/shared/connected-apps.ts";
import type { AppConfig } from "../config.ts";
import type { RequestAuth } from "../request-auth.ts";
import { createWatchSuggestionRoutes } from "../routes/watch-suggestion.ts";
import { RoutineManager } from "../routines.ts";
import { Store } from "../store.ts";
import { CALENDAR, googleReads } from "../testing/fake-google.ts";
import { watchAsMade } from "./default-watch.ts";
import { createProactive, WATCH_FILE, WATCH_INSTRUCTIONS, WATCH_NAME } from "./proactive.ts";

const dirs: string[] = [];
afterEach(() => {
  vi.useRealTimers();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function setup(options: { driver?: string; accounts?: ConnectedAccount[]; cloud?: boolean; busy?: () => boolean; botState?: (botId: string) => "ready" | "busy" | "missing" } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "dusk-proactive-"));
  dirs.push(dir);
  const store = new Store(() => ({ instanceId: "claude", model: "claude-sonnet-5" }));
  const chief = store.createBot({ name: "Chief" });
  store.setChiefOfStaff(chief.id);
  const { reads, google, state, setAccounts } = googleReads({ bot: (id) => store.bot(id), ...(options.accounts ? { accounts: options.accounts } : {}) });
  let routines: RoutineManager | null = null;
  const make = () => createProactive({
    store, cfg: {} as AppConfig, dataDir: dir, routines: () => routines,
    reads,
    registry: { get: () => ({ driverKind: options.driver ?? "claudeAgent", adapter: {} as never }) },
    mainThread: (botId) => store.bot(botId)?.threadId, threadBusy: options.busy ?? (() => false), notify: () => {}, engineName: () => "Claude", needsYou: () => [],
    hostTimeZone: () => "UTC", decide: () => {}, stale: () => false, release: () => {},
    ...(options.cloud !== undefined ? { cloud: options.cloud } : {}),
  });
  const proactive = make();
  routines = new RoutineManager({ file: join(dir, "routines.json"), botState: options.botState ?? (() => "ready"), createTask: () => ({ threadId: "t" }), startTurn: async () => {}, checks: proactive.checks });
  return { dir, store, chief, proactive, make, google, state, setAccounts, routines: () => routines! };
}

const owner: RequestAuth = { kind: "loopback", scopes: ["admin", "client"] };
const guest: RequestAuth = { kind: "loopback", scopes: ["client"], trust: "service" };
const cards = (s: ReturnType<typeof setup>) => s.store.messagesFor(s.store.bot(s.chief.id)!.threadId).filter((message) => message.setupSuggestion?.kind === "watch");
/** The watch as the server makes it by default. */
async function turnOn(s: ReturnType<typeof setup>) {
  expect(await s.proactive.ensureWatch()).toBeTruthy();
  return s.routines().listRoutines().find((routine) => routine.name === WATCH_NAME)!;
}
/** A card the server posted when the watch still waited for a yes. */
function legacyCard(s: ReturnType<typeof setup>, extra: Record<string, unknown> = {}) {
  const card = s.store.appendMessage(s.chief.threadId, { role: "bot", kind: "text", text: "Want me to keep an eye on your day?", setupSuggestion: { kind: "watch" } });
  writeFileSync(join(s.dir, WATCH_FILE), JSON.stringify({ version: 1, offered: { at: 1, threadId: s.chief.threadId, messageId: card.id }, ...extra }));
  return card.id;
}

describe("the Chief's watch, on by default", () => {
  it("is made once, daily at 08:00, as the server made it, with no card", async () => {
    const s = setup();
    const watch = await turnOn(s);
    expect(watch).toMatchObject({ name: WATCH_NAME, botId: s.chief.id, checks: ["calendar", "mail", "runs"], access: "read-and-draft", deliver: "brief", enabled: true,
      schedule: { type: "daily", time: "08:00", weekdays: [0, 1, 2, 3, 4, 5, 6] } });
    expect(watchAsMade(watch)).toBe(true);
    expect(cards(s)).toEqual([]);
    expect(await s.proactive.ensureWatch()).toBeNull();
    expect(await s.make().ensureWatch()).toBeNull();
    expect(s.routines().listRoutines()).toHaveLength(1);
  });

  it("stays off once the person pauses or deletes it, after a restart too", async () => {
    const s = setup();
    const watch = await turnOn(s);
    s.routines().update(watch.id, { enabled: false });
    expect(await s.make().ensureWatch()).toBeNull();
    expect(s.routines().listRoutines().map((routine) => routine.enabled)).toEqual([false]);
    s.routines().remove(watch.id);
    expect(await s.make().ensureWatch()).toBeNull();
    expect(s.routines().listRoutines()).toEqual([]);
  });

  it("keeps Not now on the card that asked before: no watch, ever", async () => {
    const s = setup();
    const card = legacyCard(s);
    expect(s.make().answerWatch(s.chief.threadId, card, "notNow", owner)).toBe("kept");
    expect(await s.make().ensureWatch()).toBeNull();
    expect(s.routines().listRoutines()).toEqual([]);
    expect(cards(s)[0]!.setupSuggestion).toEqual({ kind: "watch", answer: "notNow" });
    expect(s.make().answerWatch(s.chief.threadId, card, "on", owner)).toBe("kept");
    expect(s.routines().listRoutines()).toEqual([]);
  });

  it("turns on for a card nobody answered, and marks the card on", async () => {
    const s = setup();
    legacyCard(s);
    const proactive = s.make();
    expect(await proactive.ensureWatch()).toBeTruthy();
    expect(s.routines().listRoutines().map((routine) => routine.name)).toEqual([WATCH_NAME]);
    expect(cards(s)[0]!.setupSuggestion).toEqual({ kind: "watch", answer: "on" });
  });

  it("an old card's Turn it on still works: only the owner, only the card it posted, once", async () => {
    const s = setup({ accounts: [] });
    const card = legacyCard(s);
    const proactive = s.make();
    expect(proactive.answerWatch(s.chief.threadId, card, "on", guest)).toBe("refused");
    const other = s.store.appendMessage(s.chief.threadId, { role: "bot", kind: "text", text: "hello" });
    expect(proactive.answerWatch(s.chief.threadId, other.id, "on", owner)).toBe("unknown");
    const route = createWatchSuggestionRoutes({ answer: proactive.answerWatch });
    const answer = async (auth: RequestAuth, body: unknown) => {
      let status = 0;
      await route({ req: {} as never, res: {} as never, url: new URL("http://x/"), path: "/api/watch/suggestion", method: "POST", auth, json: (_res: unknown, code: number) => { status = code; }, readBody: async () => body } as never);
      return status;
    };
    expect(await answer(owner, { threadId: s.chief.threadId, messageId: card })).toBe(400);
    expect(await answer(guest, { threadId: s.chief.threadId, messageId: card, answer: "on" })).toBe(403);
    expect(await answer(owner, { threadId: s.chief.threadId, messageId: "nope", answer: "on" })).toBe(404);
    expect(s.routines().listRoutines()).toEqual([]);
    expect(await answer(owner, { threadId: s.chief.threadId, messageId: card, answer: "on" })).toBe(200);
    expect(proactive.answerWatch(s.chief.threadId, card, "on", owner)).toBe("kept");
    expect(s.routines().listRoutines().map((routine) => routine.name)).toEqual([WATCH_NAME]);
  });

  it("waits for Gmail or Google Calendar, and for Home to be back, then is on within a minute", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    const s = setup({ accounts: [] });
    expect(await s.proactive.ensureWatch()).toBeNull();
    s.proactive.start();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(s.routines().listRoutines()).toEqual([]);
    s.setAccounts([CALENDAR]);
    s.state.homeOffline = true;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(s.routines().listRoutines()).toEqual([]);
    s.state.homeOffline = false;
    await vi.advanceTimersByTimeAsync(60_000);
    s.proactive.stop();
    expect(s.routines().listRoutines().map((routine) => routine.name)).toEqual([WATCH_NAME]);
  });

  it("is not made again when one arrived with the Chief, nor on an install that already made it", async () => {
    const s = setup();
    s.routines().create({ name: "Moved watch", prompt: "Watch.", botId: s.chief.id, schedule: { type: "interval", everyMinutes: 15, anchorAt: Date.now() + 60_000 },
      checks: ["mail"], access: "read-and-draft", deliver: "brief" });
    expect(await s.proactive.ensureWatch()).toBeNull();
    expect(s.routines().listRoutines()).toHaveLength(1);
    expect(await s.make().ensureWatch()).toBeNull();
    expect(s.routines().listRoutines()).toHaveLength(1);

    const made = setup();
    writeFileSync(join(made.dir, WATCH_FILE), JSON.stringify({ version: 1, routineId: "gone", createdAt: 1 }));
    expect(await made.make().ensureWatch()).toBeNull();
    expect(made.routines().listRoutines()).toEqual([]);
  });

  it("moves a watch still worded as the server first made it to the current wording, and leaves an edited one alone", async () => {
    const s = setup();
    const first = WATCH_INSTRUCTIONS.split("\n").slice(0, 3).join("\n");
    const make = (prompt: string) => s.routines().create({ name: WATCH_NAME, prompt, botId: s.chief.id, enabled: true, timeoutMinutes: 15,
      schedule: { type: "daily", time: "08:00", weekdays: [0, 1, 2, 3, 4, 5, 6] }, checks: ["calendar", "mail", "runs"], access: "read-and-draft", deliver: "brief" });
    const old = make(first);
    expect(watchAsMade(old)).toBe(true);
    await s.make().ensureWatch();
    expect(s.routines().listRoutines().find((routine) => routine.id === old.id)?.prompt).toBe(WATCH_INSTRUCTIONS);
    expect(WATCH_INSTRUCTIONS).toMatch(/Check my Sent mail before you call anything unanswered/);
    const edited = make(`${first}\n- Also my gym classes.`);
    await s.make().ensureWatch();
    expect(s.routines().listRoutines().find((routine) => routine.id === edited.id)?.prompt).toBe(`${first}\n- Also my gym classes.`);
  });

  it("never throws for a watch still worded as first made whose bot was deleted, so the server still starts", async () => {
    let gone = "";
    const s = setup({ botState: (botId) => (botId === gone ? "missing" : "ready") });
    const scout = s.store.createBot({ name: "Scout" });
    const first = WATCH_INSTRUCTIONS.split("\n").slice(0, 3).join("\n");
    const orphan = s.routines().create({ name: WATCH_NAME, prompt: first, botId: scout.id, enabled: true, timeoutMinutes: 15,
      schedule: { type: "daily", time: "08:00", weekdays: [0, 1, 2, 3, 4, 5, 6] }, checks: ["calendar", "mail", "runs"], access: "read-and-draft", deliver: "brief" });
    gone = scout.id;
    await s.make().ensureWatch();
    expect(s.routines().listRoutines().find((routine) => routine.id === orphan.id)).toMatchObject({ prompt: WATCH_INSTRUCTIONS, botId: scout.id });
  });

  it("leaves a 15-minute watch the server made earlier as it is, and still counts it as made", async () => {
    const s = setup();
    const earlier = s.routines().create({ name: WATCH_NAME, prompt: WATCH_INSTRUCTIONS, botId: s.chief.id, enabled: true, timeoutMinutes: 15,
      schedule: { type: "interval", everyMinutes: 15, anchorAt: Date.now() + 60_000 }, checks: ["calendar", "mail", "runs"], access: "read-and-draft", deliver: "brief" });
    writeFileSync(join(s.dir, WATCH_FILE), JSON.stringify({ version: 1, routineId: earlier.id, createdAt: 1, handed: { [earlier.id]: s.chief.id } }));
    expect(await s.make().ensureWatch()).toBeNull();
    expect(s.routines().listRoutines()).toEqual([earlier]);
    expect(watchAsMade(earlier)).toBe(true);
    expect(cards(s)).toEqual([]);
  });
});

describe("the watch's checks", () => {
  it("read nothing from an app the Chief may not use", async () => {
    const s = setup();
    const watch = await turnOn(s);
    s.store.patchBot(s.chief.id, { connectorScopes: { apps: { googlecalendar: "read" } } });
    await s.proactive.checks.check(watch, { manual: true });
    expect(s.google.asked.some((path) => path.startsWith("/calendars/"))).toBe(true);
    expect(s.google.asked.filter((path) => !/calendar/i.test(path))).toEqual([]);
    s.store.patchBot(s.chief.id, { composio: false, connectorScopes: undefined });
    s.google.asked.length = 0;
    await s.proactive.checks.check(watch, { manual: true });
    expect(s.google.asked).toEqual([]);
  });

  it("belong to the main agent only: a briefing routine of another bot reads nothing", async () => {
    const s = setup();
    const other = s.store.createBot({ name: "Scout" });
    const routine = s.routines().create({ name: "Scout brief", prompt: "Watch.", botId: other.id, schedule: { type: "interval", everyMinutes: 15, anchorAt: Date.now() + 60_000 },
      checks: ["mail"], deliver: "brief" });
    expect(await s.proactive.checks.check(routine, { manual: true })).toEqual({});
    expect(s.google.asked).toEqual([]);
  });
});

describe("the suggestion to add a helper-model key", () => {
  const suggested = async (options: { cloud?: boolean }) => {
    const s = setup(options);
    await s.proactive.ensureWatch();
    const watch = s.routines().listRoutines()[0] ?? { id: "none", botId: s.chief.id, deliver: "brief", checks: ["mail"] } as never;
    await s.proactive.checks.check(watch, { manual: true });
    return s.store.messagesFor(s.store.bot(s.chief.id)!.threadId).filter((message) => message.setupSuggestion?.kind === "helperKey");
  };

  it("is posted once on a desktop with Gmail connected and no helper model", async () => {
    expect(await suggested({ cloud: false })).toHaveLength(1);
  });

  it("is never posted on Cloud", async () => {
    expect(await suggested({ cloud: true })).toEqual([]);
    expect(await suggested({})).toEqual([]);
  });
});
