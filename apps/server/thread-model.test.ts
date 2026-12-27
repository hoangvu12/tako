import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vite-plus/test";

import { DATA_DIR } from "./config.ts";
import type { ModelSelection, ProviderSnapshot } from "./contracts.ts";
import { Store, toWireTask, type TaskRecord } from "./store.ts";
import { threadModelFallback, type ThreadEngine } from "./thread-model.ts";
import type { TeamSetupRequest } from "../../packages/shared/team-setup.ts";

const sonnet: ModelSelection = { instanceId: "claude", model: "claude-sonnet-5" };
const opus: ModelSelection = { instanceId: "claude", model: "claude-opus-5" };
const codex: ModelSelection = { instanceId: "codex", model: "gpt-5-codex" };
const drivers: Record<string, string> = { claude: "claudeAgent", spare: "claudeAgent", codex: "codex" };
const open = () => new Store(() => sonnet);
const ownModel = (store: Store, botId: string, threadId: string) => store.taskByThread(botId, threadId)?.modelSelection;
const runsOn = (store: Store, botId: string, threadId: string) => store.projectBotForTask(botId, threadId)!.modelSelection;

describe("threads follow their bot's model", () => {
  beforeEach(() => {
    rmSync(DATA_DIR, { recursive: true, force: true });
  });

  it("a new thread has no model of its own and follows every change of its bot's model", () => {
    const store = open();
    const bot = store.createBot();
    const first = bot.threadId;
    const second = store.createTask(bot.id, "Second")!;
    expect(ownModel(store, bot.id, first)).toBeUndefined();
    expect(ownModel(store, bot.id, second.threadId)).toBeUndefined();
    expect(runsOn(store, bot.id, second.threadId)).toEqual(sonnet);

    store.patchBot(bot.id, { modelSelection: opus });
    expect(runsOn(store, bot.id, first)).toEqual(opus);
    expect(runsOn(store, bot.id, second.threadId)).toEqual(opus);
    store.applyModelDefault(bot.id, codex);
    expect(runsOn(store, bot.id, second.threadId)).toEqual(codex);
    store.switchTaskModel(bot.id, first, sonnet, true);
    expect(ownModel(store, bot.id, first)).toBeUndefined();
    expect(runsOn(store, bot.id, second.threadId)).toEqual(sonnet);

    const reloaded = open();
    expect(ownModel(reloaded, bot.id, first)).toBeUndefined();
    expect(ownModel(reloaded, bot.id, second.threadId)).toBeUndefined();
    reloaded.patchBot(bot.id, { modelSelection: opus });
    expect(runsOn(reloaded, bot.id, second.threadId)).toEqual(opus);
    expect(JSON.parse(readFileSync(join(DATA_DIR, "bots.json"), "utf8"))[0].tasks
      .every((task: TaskRecord) => !("modelSelection" in task))).toBe(true);
  });

  it("a person's pick in one thread survives every change of the bot's model", () => {
    const store = open();
    const bot = store.createBot();
    const picked = store.createTask(bot.id, "Picked")!;
    const follower = store.createTask(bot.id, "Follower")!;
    store.switchTaskModel(bot.id, picked.threadId, codex, false);
    expect(ownModel(store, bot.id, picked.threadId)).toEqual(codex);

    store.patchBot(bot.id, { modelSelection: opus });
    store.applyModelDefault(bot.id, { ...opus, effort: "high" });
    store.switchTaskModel(bot.id, follower.threadId, sonnet, true);
    store.applyTeamSetup({ version: 1, requestId: "setup", botId: bot.id, threadId: bot.threadId, reason: "Requested", createdAt: 1,
      requesterRevision: "fixture", newTeams: [], operations: [{ action: "update", botId: bot.id, fields: { modelSelection: opus } }] } as TeamSetupRequest);
    expect(runsOn(store, bot.id, picked.threadId)).toEqual(codex);
    expect(runsOn(store, bot.id, follower.threadId)).toEqual(opus);
    expect(ownModel(open(), bot.id, picked.threadId)).toEqual(codex);
  });

  it("picking the bot's own model in a thread is following the bot", () => {
    const store = open();
    const bot = store.createBot();
    store.switchTaskModel(bot.id, bot.threadId, codex, false);
    store.switchTaskModel(bot.id, bot.threadId, sonnet, false);
    expect(ownModel(store, bot.id, bot.threadId)).toBeUndefined();
    store.patchBot(bot.id, { modelSelection: opus });
    expect(runsOn(store, bot.id, bot.threadId)).toEqual(opus);
  });

  it("a thread opened from a thread with its own model starts on that model; one opened from a follower follows", () => {
    const store = open();
    const bot = store.createBot();
    const child = store.createTask(bot.id, "Child", false, undefined, undefined, codex)!;
    const fresh = store.createTask(bot.id, "Fresh", false)!;
    expect(ownModel(store, bot.id, child.threadId)).toEqual(codex);
    expect(ownModel(store, bot.id, fresh.threadId)).toBeUndefined();
    const same = store.createTask(bot.id, "Same", false, undefined, undefined, sonnet)!;
    expect(ownModel(store, bot.id, same.threadId)).toBeUndefined();
  });

  it("followBotModel clears exactly the listed threads' own model, in one write", () => {
    const store = open();
    const bot = store.createBot();
    const first = bot.threadId;
    store.patchBot(bot.id, { modelSelection: codex });
    const one = store.createTask(bot.id, "One on Claude")!;
    const two = store.createTask(bot.id, "Two on Claude")!;
    const same = store.createTask(bot.id, "On the same engine")!;
    const untouched = store.createTask(bot.id, "Not listed")!;
    store.switchTaskModel(bot.id, one.threadId, sonnet, false);
    store.switchTaskModel(bot.id, two.threadId, sonnet, false);
    store.switchTaskModel(bot.id, same.threadId, { ...codex, effort: "high" }, false);
    store.switchTaskModel(bot.id, untouched.threadId, opus, false);
    const resets: Array<[ModelSelection, ModelSelection]> = [];
    const moved = store.followBotModel(bot.id, [one.threadId, two.threadId, same.threadId, first], (from, to) => {
      resets.push([from, to]);
      return { rewound: true };
    });
    expect(moved.sort()).toEqual([one.threadId, two.threadId, same.threadId].sort());
    expect(store.taskByThread(bot.id, one.threadId)).toMatchObject({ rewound: true });
    expect(store.taskByThread(bot.id, one.threadId)?.modelSelection).toBeUndefined();
    expect(ownModel(store, bot.id, untouched.threadId)).toEqual(opus);
    expect(resets.map(([, to]) => to)).toEqual([codex, codex, codex]);
    const reloaded = open();
    expect(ownModel(reloaded, bot.id, one.threadId)).toBeUndefined();
    expect(ownModel(reloaded, bot.id, untouched.threadId)).toEqual(opus);
  });

  it("the wire carries the model a thread runs on and whether it follows the bot", () => {
    const store = open();
    const bot = store.createBot();
    const first = bot.threadId;
    const picked = store.createTask(bot.id, "Picked")!;
    store.switchTaskModel(bot.id, picked.threadId, codex, false);
    const tasks = store.tasks(bot.id);
    const follower = tasks.find((task) => task.threadId === first)!;
    expect(toWireTask(follower, sonnet)).toMatchObject({ modelSelection: sonnet, followsBotModel: true });
    expect(toWireTask(tasks.find((task) => task.threadId === picked.threadId)!, sonnet)).toMatchObject({ modelSelection: codex, followsBotModel: false });
  });
});

describe("threadModelFallback", () => {
  const snapshot = (overrides: Partial<ProviderSnapshot> = {}): ProviderSnapshot => ({ state: "available", authenticated: true, ...overrides });
  const engine = (instanceId: string, overrides: Partial<ThreadEngine> = {}): ThreadEngine => ({
    instanceId, driverKind: drivers[instanceId] ?? "claudeAgent", enabled: true, snapshot: snapshot(),
    models: { default: "claude-sonnet-5", options: [{ id: "claude-sonnet-5", label: "Sonnet" }, { id: "claude-opus-5", label: "Opus" }, { id: "gpt-5-codex", label: "Codex" }] },
    ...overrides,
  });
  const spare: ModelSelection = { instanceId: "spare", model: "claude-opus-5" };
  const engines = (overrides: Record<string, ThreadEngine | undefined>) => (instanceId: string) =>
    Object.hasOwn(overrides, instanceId) ? overrides[instanceId] : engine(instanceId);

  it("runs a model that can run as picked", () => {
    expect(threadModelFallback(spare, sonnet, engines({}))).toBeNull();
  });

  it("gives way when the engine is gone, disabled, unavailable, or not allowed", () => {
    expect(threadModelFallback(spare, sonnet, engines({ spare: undefined }))).toBe("unavailable");
    expect(threadModelFallback(spare, sonnet, engines({ spare: engine("spare", { enabled: false }) }))).toBe("unavailable");
    expect(threadModelFallback(spare, sonnet, engines({ spare: engine("spare", { snapshot: { state: "unavailable", reason: "missing" } }) }))).toBe("unavailable");
  });

  it("runs a model its engine's catalog does not list as picked: IDs are free-form", () => {
    expect(threadModelFallback({ ...spare, model: "claude-sonnet-4-6[1m]" }, sonnet, engines({}))).toBeNull();
    expect(threadModelFallback({ ...spare, variant: "low" }, sonnet, engines({}))).toBeNull();
  });

  it("gives way to a signed-out engine only when the bot's model is on another engine that can run", () => {
    const signedOut = engine("spare", { snapshot: snapshot({ authenticated: false }) });
    expect(threadModelFallback(spare, sonnet, engines({ spare: signedOut }))).toBe("signed-out");
    const claudeOut = engine("claude", { snapshot: snapshot({ authenticated: false }) });
    expect(threadModelFallback(opus, sonnet, engines({ claude: claudeOut }))).toBeNull();
    expect(threadModelFallback(spare, sonnet, engines({ spare: signedOut, claude: claudeOut }))).toBeNull();
    expect(threadModelFallback(spare, sonnet, engines({ spare: signedOut, claude: undefined }))).toBeNull();
    expect(threadModelFallback(spare, sonnet, engines({ spare: signedOut, claude: engine("claude", { enabled: false }) }))).toBeNull();
    expect(threadModelFallback(spare, sonnet, engines({ spare: { ...signedOut, access: "custom" } }))).toBeNull();
  });

  it("never gives way to the same model", () => {
    expect(threadModelFallback(sonnet, sonnet, engines({ claude: undefined }))).toBeNull();
  });
});
