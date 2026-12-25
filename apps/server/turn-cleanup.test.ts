import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { expect, it } from "vite-plus/test";
import { changedInstanceIds, engineLaunches } from "./config.ts";

// Runs the real cleanup functions sliced from index.ts: importing index.ts would start a server.
const source = readFileSync(new URL("./index.ts", import.meta.url), "utf8");
function section(start: string, end: string) {
  // Line-anchored: `function bindTurnComputer(` also matches inside `async function bindTurnComputer(`.
  const lineStart = (marker: string, from: number) => {
    if (from === 0 && source.startsWith(marker)) return 0;
    const at = source.indexOf(`\n${marker}`, from);
    return at < 0 ? -1 : at + 1;
  };
  const from = lineStart(start, 0), to = from < 0 ? -1 : lineStart(end, from + start.length);
  if (from < 0 || to <= from) throw new Error(`Cleanup test section moved: ${start}`);
  return source.slice(from, to);
}
const code = ts.transpileModule([
  // noteTeammatesLeftRunning lives in host/person-stop.ts now and is stubbed below, so the two interrupts are one slice.
  section("async function interruptDirectThread(", "async function interruptAllDirectThreads("),
  section("function releaseTurnResources(", "async function bindTurnComputer("),
].join("\n"), { compilerOptions: { target: ts.ScriptTarget.ESNext } }).outputText;
const reloadProvidersCode = ts.transpileModule(
  section("/** The engine a bot's process in a conversation runs on", "// Config writes replace the engines they change."),
  { compilerOptions: { target: ts.ScriptTarget.ESNext } },
).outputText;

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>(yes => { resolve = yes; });
  return { promise, resolve };
}
type Owner = { threadId: string; generation: string };
type Bot = { id: string; busy: boolean; modelSelection: { instanceId: string } };
function fixture(threadIds = ["first"]) {
  const bots = new Map<string, Bot>(), tasks = new Map<string, { threadId: string; busy: boolean }>();
  const owners = new Map<string, Owner>(), generations = new Map<string, string>();
  const directBots = new Map<string, Bot>();
  const vmLeases = new Map<string, object>(), approvals = new Set<string>(), screens = new Set<string>(), watched = new Set<string>();
  const autoVmClaims = new Map<string, { owner: { threadId: string; generation: string } }>();
  // An open "may I use your computer?" question, by thread, for the generation that asked it.
  const yourComputerAsks = new Map<string, string>();
  const started = new Map<string, ReturnType<typeof deferred>>(), interrupted = new Map<string, ReturnType<typeof deferred>>();
  const interruptCalls: string[] = [], cancelled: string[] = [], revoked: string[] = [], messages: string[] = [], settled: string[] = [], detached: string[] = [];
  const causes: Array<{ threadId: string; cause: string; interrupted: boolean }> = [];
  // What Stop does and a computer-wait park must not: stop the request, its teammates, the person's message.
  const directRequestOwners = new Map<string, { messageId?: string; stopped: boolean; generations: Set<string> }>();
  const stopAwaiting: string[] = [], patched: Array<[string, string, object]> = [];
  const stoppedCards: string[] = [];
  for (const threadId of threadIds) {
    const bot = { id: threadId, busy: true, modelSelection: { instanceId: "old" } };
    bots.set(threadId, bot); tasks.set(threadId, { threadId, busy: true });
    owners.set(threadId, { threadId, generation: `old-${threadId}` });
    generations.set(threadId, `old-${threadId}`);
    directBots.set(threadId, bot);
    vmLeases.set(threadId, {}); approvals.add(threadId); screens.add(threadId); watched.add(threadId);
    autoVmClaims.set(threadId, { owner: { threadId, generation: `old-${threadId}` } });
    yourComputerAsks.set(threadId, `old-${threadId}`);
    started.set(threadId, deferred()); interrupted.set(threadId, deferred());
  }
  const context = vm.createContext({
    companyShutdown: false, providerInstancesChanging: new Set(),
    providerAuthSessions: { clearInstance() {} }, bus: { detach: (id: string) => detached.push(id) },
    liveTurnByThread: new Map(), stoppedTurnText: (_threadId: string, _turnId: string | undefined, cause: string) => cause,
    turnStops: { stopping: (threadId: string, _turnId: string | undefined, cause: string) => causes.push({ threadId, cause, interrupted: interruptCalls.includes(threadId) }) },
    stoppedTurnOutcome: ({ reason }: { reason: string }) => reason,
    store: {
      get bots() { return [...bots.values()]; },
      tasks: (botId: string) => [tasks.get(botId)],
      bot: (botId: string) => bots.get(botId),
      taskByThread: (_botId: string, threadId: string) => tasks.get(threadId),
      appendMessage: (threadId: string) => messages.push(threadId),
      patchMessage: (threadId: string, messageId: string, patch: object) => patched.push([threadId, messageId, patch]),
      setTaskActivity: (_botId: string, threadId: string) => { tasks.get(threadId)!.busy = false; },
      setActivity: (botId: string) => { bots.get(botId)!.busy = false; },
    },
    threadBusy: (_botId: string, threadId: string) => tasks.get(threadId)?.busy,
    botForThread: (botId: string, threadId: string) => directBots.get(threadId) ?? bots.get(botId),
    registry: { get: () => ({ adapter: { interruptTurn: (threadId: string) => {
      interruptCalls.push(threadId); started.get(threadId)!.resolve(); return interrupted.get(threadId)!.promise;
    } } }) },
    turnResourceOwners: owners, directTurnGenerationByThread: generations, checkpointStops: new Map(), directTurnBots: directBots,
    directRequestOwners,
    autoVmClaims,
    cancelYourComputerAsks: (threadId: string, generation?: string) => {
      if (generation === undefined || yourComputerAsks.get(threadId) === generation) yourComputerAsks.delete(threadId);
    },
    cancelMacAsks() {},
    deviceComputers: { turnCutOff() {} },
    // the slice now carries the desktop scratch notes that sit between releaseTurnResources and bindTurnComputer
    BoxDiskNotes: class { record() {} note() { return ""; } },
    turnResources: { release() {} }, cloudComputerPower: { released() {} }, settlingResourceOwners: new Map(), turnComputerResources: new Map(), sharedComputerTurns: new Map(), turnVpsTargets: new Map(), computerRelay: { close() {} },
    coordinator: { stopAwaitingDirect: (threadId: string) => { stopAwaiting.push(threadId); } },
    stopParkedCards: (threadId: string) => stoppedCards.push(threadId),
    cancelDirectTurnDispatch: (_botId: string, threadId: string) => cancelled.push(threadId),
    revokeInternalCapabilitiesForThread: (threadId: string) => revoked.push(threadId),
    releaseLocalVmThread: (threadId: string) => vmLeases.delete(threadId),
    stopScreenPoller: (_botId: string, threadId: string) => screens.delete(threadId),
    watchdog: { settle: (threadId: string) => watched.delete(threadId) },
    closeOpenApprovals: (threadId: string) => approvals.delete(threadId),
    finalizeDelegationWatch() {}, routines: { failThread() {} }, quickReplies: { stop() {} },
    settleDirectFollowup: (generation: string) => settled.push(generation),
  });
  context.runningTurnInstance = (bot: Bot) => context.registry.get(bot.modelSelection.instanceId);
  vm.runInContext(code, context, { filename: "index.ts (turn cleanup fixture)" });
  return {
    bots, tasks, owners, directBots, vmLeases, approvals, screens, watched,
    autoVmClaims, yourComputerAsks,
    interruptCalls, cancelled, revoked, messages, settled, detached, causes,
    directRequestOwners, stopAwaiting, patched,
    context,
    interrupt: (threadId: string) => context.interruptDirectThread(threadId, threadId) as Promise<void>,
    park: (threadId: string) => context.interruptTurnOnly(threadId, threadId) as Promise<void>,
    started: (threadId: string) => started.get(threadId)!.promise,
    finish: (threadId: string) => interrupted.get(threadId)!.resolve(),
    replace: (threadId: string) => {
      const bot = { id: threadId, busy: true, modelSelection: { instanceId: "personal" } };
      bots.set(threadId, bot); tasks.get(threadId)!.busy = true;
      owners.set(threadId, { threadId, generation: `personal-${threadId}` });
      generations.set(threadId, `personal-${threadId}`);
      directBots.set(threadId, bot);
      vmLeases.set(threadId, {}); approvals.add(threadId); screens.add(threadId); watched.add(threadId);
      autoVmClaims.set(threadId, { owner: { threadId, generation: `personal-${threadId}` } });
    },
  };
}

function expectPersonalResources(f: ReturnType<typeof fixture>, threadId: string) {
  expect(f.owners.get(threadId)?.generation).toBe(`personal-${threadId}`);
  expect(f.autoVmClaims.get(threadId)?.owner?.generation).toBe(`personal-${threadId}`);
  expect(f.vmLeases.has(threadId)).toBe(true);
  expect(f.approvals.has(threadId)).toBe(true);
  expect(f.screens.has(threadId)).toBe(true);
  expect(f.watched.has(threadId)).toBe(true);
  expect(f.messages).not.toContain(threadId);
}

it("interruptDirectThread cannot close a replacement generation's approval after awaiting its adapter", async () => {
  const f = fixture(), interrupted = f.interrupt("first");
  await f.started("first"); f.replace("first"); f.finish("first"); await interrupted;
  expectPersonalResources(f, "first");
});

it("interruptTurnOnly ends the engine's turn without stopping the request or its teammates", async () => {
  const f = fixture();
  f.directRequestOwners.set("first", { messageId: "m1", stopped: false, generations: new Set(["old-first"]) });
  const parked = f.park("first");
  await f.started("first"); f.finish("first"); await parked;
  expect(f.interruptCalls).toEqual(["first"]);
  expect(f.cancelled).toEqual(["first"]);
  expect(f.revoked).toEqual(["first"]);
  expect(f.approvals.has("first")).toBe(false);
  expect(f.directRequestOwners.get("first")).toMatchObject({ stopped: false });
  expect(f.stopAwaiting).toEqual([]);
  expect(f.patched).toEqual([]);

  const g = fixture();
  g.directRequestOwners.set("first", { messageId: "m1", stopped: false, generations: new Set(["old-first"]) });
  const stopped = g.interrupt("first");
  await g.started("first"); g.finish("first"); await stopped;
  expect(g.directRequestOwners.get("first")).toMatchObject({ stopped: true });
  expect(g.stopAwaiting).toEqual(["first"]);
  expect(g.patched).toEqual([["first", "m1", { requestCancelled: true }]]);
});

it("interruptTurnOnly cannot close a replacement generation's approval after awaiting its adapter", async () => {
  const f = fixture(), parked = f.park("first");
  await f.started("first"); f.replace("first"); f.finish("first"); await parked;
  expectPersonalResources(f, "first");
});

function reloadFixture() {
  type Thread = { botId: string; threadId: string; engine: string; busy: boolean };
  const threads: Thread[] = [
    { botId: "eli", threadId: "eli-work", engine: "compat", busy: true },
    { botId: "mira", threadId: "mira-work", engine: "claude", busy: true },
    { botId: "eli", threadId: "eli-idle", engine: "compat", busy: false },
    { botId: "mira", threadId: "mira-idle", engine: "claude", busy: false },
  ];
  let configs: Record<string, { driver: string; environment?: Record<string, string> }> = {
    compat: { driver: "openai-compat", environment: { OPENAI_COMPAT_API_KEY: "k1" } },
    claude: { driver: "claudeAgent" },
  };
  const log: string[] = [], settled: Array<{ generation: string; text: string }> = [], revoked: string[] = [];
  const slot = (botId: string) => [`${botId} agents`, { grants: "", token: `t-${botId}` }] as const;
  const bearers = new Map(threads.map(thread => [thread.threadId, new Map([slot(thread.botId)])] as const));
  const capabilities = new Map(threads.filter(thread => thread.busy)
    .map(turn => [`cap-${turn.threadId}`, { botId: turn.botId, threadId: turn.threadId }]));
  const context = vm.createContext({
    providerFleetReloading: false, providerInstancesChanging: new Set<string>(),
    instanceConfigs: () => configs, cfg: {}, changedInstanceIds, engineLaunches: (launched: typeof configs) => engineLaunches(launched, {}),
    internalCapabilities: capabilities, sessionCredentials: bearers,
    revokeEarlierTurnCapabilities: (threadId: string) => {
      revoked.push(threadId);
      for (const [token, capability] of capabilities) if (capability.threadId === threadId) capabilities.delete(token);
    },
    runningTurnEngines: new Map(threads.filter(thread => thread.busy)
      .map(thread => [thread.threadId, { instanceId: thread.engine }])),
    botForThread: (botId: string) => ({ modelSelection: { instanceId: botId === "eli" ? "compat" : "claude" } }),
    store: {
      bots: [{ id: "eli" }, { id: "mira" }],
      tasks: (botId: string) => threads.filter(thread => thread.botId === botId),
      taskByThread: (_botId: string, threadId: string) => threads.find(thread => thread.threadId === threadId),
      appendMessage: (threadId: string, message: { tool: { name: string } }) => log.push(`message:${threadId}:${message.tool.name}`),
      setTaskActivity: (_botId: string, threadId: string) => { threads.find(thread => thread.threadId === threadId)!.busy = false; },
      setActivity() {},
    },
    threadBusy: (_botId: string, threadId: string) => threads.find(thread => thread.threadId === threadId)!.busy,
    turnResourceOwners: new Map(threads.map(thread => [thread.threadId, { threadId: thread.threadId, generation: `gen-${thread.threadId}` }])),
    providerAuthSessions: { clearInstance: (id: string) => log.push(`auth:${id}`) },
    bus: { detach: (id: string) => log.push(`detach:${id}`), attach: (instances: Array<{ instanceId: string }>) => log.push(`attach:${instances.map(instance => instance.instanceId)}`) },
    registry: {
      dispose: async (id: string) => { log.push(`dispose:${id}`); },
      load: async (loaded: object) => { log.push(`load:${Object.keys(loaded)}`); },
      get: (id: string) => ({ instanceId: id }),
    },
    cancelDirectTurnDispatch: (_botId: string, threadId: string) => log.push(`cancel:${threadId}`),
    liveTurnByThread: new Map(),
    stoppedTurnText: (threadId: string, _turnId: string | undefined, cause: string) => `${cause} (${threadId})`,
    stoppedTurnOutcome: ({ reason }: { reason: string }) => reason,
    stopScreenPoller() {}, releaseLocalVmThread() {}, releaseTurnResources() {}, endForeignTurns() {}, vpsThreadEnded() {},
    watchdog: { settle() {} }, closeOpenApprovals() {}, directTurnBots: new Map(),
    finalizeDelegationWatch: (_threadId: string, _ok: boolean, _reply: string, why: string) => log.push(`delegation:${why}`),
    routines: { failThread() {} }, failedTurnRow: (name: string) => ({ name, ok: false }),
    settleDirectFollowup: (generation: string, outcome: { text: string }) => settled.push({ generation, text: outcome.text }),
    retryDelegationsWaitingOn() {},
    drainQueuedSends() {},
  });
  vm.runInContext(reloadProvidersCode, context, { filename: "index.ts (provider reload fixture)" });
  const save = (next: typeof configs) => {
    const before = configs;
    configs = next;
    return context.reloadProviders(engineLaunches(before, {})) as Promise<void>;
  };
  const held = () => Object.fromEntries([...bearers].map(([threadId, slots]) => [threadId, [...slots.keys()]]));
  return { threads, log, settled, revoked, held, save, configs: () => configs, context };
}

it("saving the same provider settings again interrupts no turn and replaces no engine", async () => {
  const f = reloadFixture();
  const before = f.held();
  await f.save(structuredClone(f.configs()));
  expect(f.log).toEqual([]);
  expect(f.settled).toEqual([]);
  expect(f.revoked).toEqual([]);
  expect(f.held()).toEqual(before);
  expect(f.threads.filter(thread => thread.busy).map(thread => thread.threadId)).toEqual(["eli-work", "mira-work"]);
});

it("a changed key replaces only its engine and tells only that engine's requesters why", async () => {
  const f = reloadFixture();
  await f.save({ ...f.configs(), compat: { driver: "openai-compat", environment: { OPENAI_COMPAT_API_KEY: "k2" } } });
  expect(f.log.filter(line => line.includes("claude") || line.includes("mira"))).toEqual([]);
  expect(f.revoked).toEqual(["eli-work"]);
  expect(f.held()).toEqual({
    "eli-work": [], "eli-idle": [], "mira-work": ["mira agents"], "mira-idle": ["mira agents"],
  });
  expect(f.log).toEqual(expect.arrayContaining(["auth:compat", "detach:compat", "cancel:eli-work", "load:compat", "attach:compat",
    "message:eli-work:turn interrupted: provider settings changed"]));
  expect(f.settled).toEqual([{ generation: "gen-eli-work", text: "turn interrupted: provider settings changed (eli-work)" }]);
  expect(f.threads.find(thread => thread.threadId === "mira-work")?.busy).toBe(true);
  expect(f.threads.find(thread => thread.threadId === "eli-work")?.busy).toBe(false);
  expect(f.context.providerInstancesChanging.size).toBe(0);
  expect(f.context.providerFleetReloading).toBe(false);
});
