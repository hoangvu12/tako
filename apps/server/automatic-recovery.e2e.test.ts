import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, expect, it } from "vite-plus/test";
import { runControlTako } from "../../scripts/control-tako.ts";
import { removeTempDir } from "./testing/cleanup.ts";
import { readHandoffs } from "./testing/handoff-rows.ts";
import { setMode } from "./testing/permission-mode.ts";
import { launchRestartableServer } from "./testing/restartable-server.ts";

const primary = { instanceId: "opencodeGo", model: "fixture/recovery" };
const secondOf = (id: string) => `${id}Second`;
const secondary = { instanceId: secondOf(primary.instanceId), model: primary.model };
const backup = { instanceId: "claude", model: "claude-sonnet-5" };
const transient = { code: -32603, message: "Internal error", data: { details: "Upstream connection timed out" } };
const jsonLines = (path: string): any[] => existsSync(path)
  ? readFileSync(path, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line)) : [];
const CATALOG_PROBE_FOLDER = ["", "providers", "opencode", "discovery"].join(sep);
const turnCalls = (path: string) => jsonLines(path).filter((call) => !String(call.cwd ?? "").endsWith(CATALOG_PROBE_FOLDER));

const ownFile = (name: string) => fileURLToPath(new URL(`./testing/${name}`, import.meta.url));
const NEVER_THE_REAL_PROGRAMS = ["cursor", "githubCopilot", "qwen", "hermes", "pi", "grok", "kimi", "droid", "antigravity"];
const FAILURES = {
  opencodeGo: { FAKE_ACP_RPC_FAILURE_METHOD: "initialize" },
  heldStart: { FAKE_ACP_RPC_FAILURE_METHOD: "initialize" },
  acceptsPrompt: { FAKE_ACP_RPC_FAILURE_METHOD: "session/prompt" },
  partialOutput: { FAKE_ACP_RPC_FAILURE_METHOD: "session/prompt", FAKE_ACP_RPC_FAILURE_AFTER_OUTPUT: "1" },
};
type FailingAi = keyof typeof FAILURES;
const failingAi = (instanceId: FailingAi) => ({ instanceId, model: primary.model });
type RecoveryServer = Awaited<ReturnType<typeof recoveryServer>>;

async function recoveryServer(options: { failing: FailingAi[]; scripted?: boolean; backupFails?: boolean; codexBackup?: boolean }) {
  const folder = mkdtempSync(join(tmpdir(), "tako-recovery-"));
  const failureFile = join(folder, "startup-failure.json");
  const gateFile = join(folder, "startup-release");
  const rpcFile = join(folder, "primary-rpc.jsonl");
  const backupFile = join(folder, "backup-prompts.jsonl");
  const planPath = join(folder, "room-plan.json");
  if (options.scripted) writeFileSync(planPath, "{}");
  const cli = ownFile("fake-acp-cli.ts");
  const failingAis = options.failing.flatMap((id) => {
    const instance = { driver: "opencodeGo", config: { cli }, environment: {
      FAKE_ACP_MODELS: primary.model, FAKE_ACP_RPC_APPEND_FILE: rpcFile, FAKE_ACP_RPC_FAILURE_FILE: failureFile, ...FAILURES[id],
      ...(id === "heldStart" ? { FAKE_ACP_RPC_FAILURE_GATE: gateFile } : {}),
    } };
    return [[id, { ...instance, displayName: "Primary fixture" }], [secondOf(id), { ...instance, displayName: "Second startup fixture" }]] as const;
  });
  const server = await launchRestartableServer({
    config: {
      features: { smartSetupChoices: false, llmThreadTitles: false },
      automaticRecovery: { enabled: true, backup },
    },
    instances: {
      ...Object.fromEntries(NEVER_THE_REAL_PROGRAMS.map((id) => [id, { driver: "not-a-real-driver" }])),
      history: { driver: "opencodeGo", displayName: "History fixture", config: { cli }, environment: { FAKE_ACP_MODELS: primary.model } },
      ...Object.fromEntries(failingAis),
      codex: options.codexBackup ? { driver: "codex", config: { cli: ownFile("fake-codex-app-server.ts") } } : { driver: "not-a-real-driver" },
      claude: {
        driver: "claudeAgent", displayName: "Verification fixture", config: { cli: ownFile("fake-claude-cli.ts") },
        environment: {
          ...(options.scripted ? { FAKE_CLAUDE_ROOM_PLAN: planPath } : {}),
          FAKE_CLAUDE_PROMPTS: backupFile, FAKE_CLAUDE_TOOL_CALLS: "[]", FAKE_CLAUDE_MODE: options.backupFails ? "not-logged-in" : "happy",
        },
      },
    },
  });
  const { url, dataDir, logPath } = server;
  const dumpFile = join(dataDir, "fake-claude-dump.json");
  const api = async (method: string, path: string, body?: unknown, expectedStatus?: number): Promise<any> => {
    const response = await fetch(url + path, {
      method, headers: { "content-type": "application/json", origin: url },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal: AbortSignal.timeout(30_000),
    });
    const result = await response.json();
    const context = `${method} ${path}: ${JSON.stringify(result)}`;
    if (expectedStatus === undefined) expect(response.ok, context).toBe(true);
    else expect(response.status, context).toBe(expectedStatus);
    return result;
  };
  const modelsRead = async () => {
    const wanted = [...failingAis.map(([id]) => [id, primary.model]), ...(options.codexBackup ? [["codex", "gpt-fake-default"]] : [])];
    const deadline = Date.now() + 20_000;
    for (;;) {
      const { instances } = await api("GET", "/api/instances") as { instances: any[] };
      if (wanted.every(([id, model]) => instances.find((instance) => instance.instanceId === id)?.models.options.some((option: any) => option.id === model))) return;
      if (Date.now() > deadline) throw new Error(`the server did not read every AI's models; see ${logPath}`);
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
  };
  await modelsRead();
  const { bots } = await api("GET", "/api/bots") as { bots: Array<{ id: string; chiefOfStaff?: boolean }> };
  await api("PATCH", `/api/bots/${bots.find((bot) => bot.chiefOfStaff)!.id}`, { chiefOfStaff: false });
  return {
    url, api, dataDir, logPath, planPath, failureFile, gateFile,
    calls: () => turnCalls(rpcFile),
    backupPrompts: () => jsonLines(backupFile),
    backupReceipt: () => {
      const { argv, prompt, systemPrompt } = JSON.parse(readFileSync(dumpFile, "utf8")) as { argv: string[]; prompt: unknown; systemPrompt: string };
      return { argv, prompt, systemPrompt };
    },
    forgetEarlierCases: () => { for (const file of [failureFile, gateFile, rpcFile, backupFile, dumpFile]) rmSync(file, { force: true }); },
    fail: (error: unknown) => writeFileSync(failureFile, JSON.stringify(error)),
    restart: async (change: () => void) => {
      await server.stop();
      const armed = readFileSync(failureFile, "utf8");
      rmSync(failureFile);
      change();
      await server.start();
      await modelsRead();
      writeFileSync(failureFile, armed);
    },
    close: async () => { await server.close(); await removeTempDir(folder); },
  };
}

type RecoveryCase = Omit<RecoveryServer, "close" | "fail" | "forgetEarlierCases"> & { control: (...args: string[]) => Promise<any>; evidence: unknown[] };

let evidenceFiles = 0;
async function recoveryCase(server: RecoveryServer, check: (fixture: RecoveryCase) => Promise<void>) {
  const evidence: unknown[] = [{ url: server.url }];
  const control = async (...args: string[]) => {
    const result = await runControlTako([...args, "--url", server.url]) as any;
    evidence.push({ command: args, result });
    return result;
  };
  server.fail(transient);
  try {
    await check({ ...server, control, evidence });
  } finally {
    evidence.push({ calls: server.calls(), backupPrompts: server.backupPrompts() });
    const evidencePath = `${server.logPath}.${++evidenceFiles}.json`;
    writeFileSync(evidencePath, JSON.stringify(evidence, null, 2));
    console.info(JSON.stringify({ logPath: server.logPath, evidencePath }));
  }
}

let shared: RecoveryServer;
beforeAll(async () => { shared = await recoveryServer({ failing: ["opencodeGo", "heldStart", "acceptsPrompt", "partialOutput"] }); }, 90_000);
afterAll(async () => { await shared?.close(); }, 60_000);

async function onSharedServer({ enabled = true }: { enabled?: boolean }, check: (fixture: RecoveryCase) => Promise<void>) {
  shared.forgetEarlierCases();
  await shared.api("PUT", "/api/config", { automaticRecovery: { enabled, backup } });
  await setMode(shared.url, "auto");
  await recoveryCase(shared, check);
}

async function onOwnServer(options: Parameters<typeof recoveryServer>[0], check: (fixture: RecoveryCase) => Promise<void>) {
  const server = await recoveryServer(options);
  try { await recoveryCase(server, check); } finally { await server.close(); }
}

it("recovers once on the same thread with its history and permissions, leaving the bot default and sibling unchanged", async () => {
  await onSharedServer({}, async ({ url, api, control, calls, backupPrompts, backupReceipt, evidence }) => {
    const { bot } = await control("new-bot", "--name", "Recover in place");
    const threadId = bot.activeTaskId;
    const route = `/api/bots/${bot.id}/tasks/${threadId}`;
    const send = (text: string) => control("send", "--bot", bot.id, "--task", threadId, "--text", text);
    const wait = () => control("wait", "--bot", bot.id, "--task", threadId, "--timeout", "30");
    await setMode(url, "supervised");
    await api("PATCH", route, { modelSelection: { ...primary, instanceId: "history" } });
    await send("REMEMBER_AUTOMATIC_RECOVERY_7Q");
    expect((await wait()).status).toBe("settled");
    await api("PATCH", route, { modelSelection: primary, updateBotDefault: true });
    const { task: sibling } = await api("POST", `/api/bots/${bot.id}/tasks`, { title: "Sibling keeps primary" });
    const state = async () => (await api("GET", "/api/bots")).bots.find((entry: any) => entry.id === bot.id);
    const before = await state();
    const beforeTask = before.tasks.find((task: any) => task.threadId === threadId);
    const text = "RECOVER_THIS_WORK_ONCE_8R";
    await send(text);
    expect((await wait()).status).toBe("settled");
    expect(calls().filter((call) => call.method === "initialize.error")).toHaveLength(1);
    expect(calls().filter((call) => call.method === "session/prompt")).toHaveLength(0);
    expect(backupPrompts()).toHaveLength(1);
    const receipt = backupReceipt();
    const prompt = JSON.stringify(receipt.prompt);
    expect(prompt).toContain("REMEMBER_AUTOMATIC_RECOVERY_7Q");
    expect(prompt).toContain("hello from fake acp");
    expect(prompt.split(text)).toHaveLength(2);
    expect(receipt.argv[receipt.argv.indexOf("--permission-mode") + 1]).toBe("default");
    const messages = (await api("GET", `/api/threads/${threadId}/messages?limit=100`)).messages as any[];
    expect(messages.filter((message) => message.role === "user" && message.text === text)).toHaveLength(1);
    expect(messages.find((message) => message.role === "user" && message.text === text).requestPending).toBe(false);
    expect(messages.filter((message) => message.tool?.name?.startsWith("recovery:"))).toHaveLength(1);
    expect(messages.findLast((message) => message.role === "bot" && message.kind === "text")).toMatchObject({
      text: "hello from fake claude", turnSucceeded: true,
    });
    const after = await state();
    const task = after.tasks.find((entry: any) => entry.threadId === threadId);
    expect(task).toMatchObject({ modelSelection: backup, busy: false });
    expect(after.modelSelection).toEqual(primary);
    expect(after.tasks.find((entry: any) => entry.threadId === sibling.threadId).modelSelection).toEqual(primary);
    await control("messages", "--bot", bot.id, "--task", threadId, "--limit", "20");
    evidence.push({ beforeTask, task, messages, receipt });
  });
}, 90_000);

it("answers on the backup at the thinking level that backup was given", async () => {
  await onSharedServer({}, async ({ api, control, backupReceipt }) => {
    const { bot } = await control("new-bot", "--name", "Thinking backup");
    const threadId = bot.activeTaskId;
    const saved = async () => (await api("GET", "/api/bots")).bots.find((entry: any) => entry.id === bot.id);
    await api("PATCH", `/api/bots/${bot.id}`, { fallback: [{ ...backup, effort: "extreme" }] }, 400);
    await api("PATCH", `/api/bots/${bot.id}`, { fallback: [{ ...backup, effort: "none" }] }, 400);
    await api("PATCH", `/api/bots/${bot.id}`, { modelSelection: primary, fallback: [{ ...backup, effort: "high" }] });
    expect((await saved()).fallback).toEqual([{ ...backup, effort: "high" }]);
    await control("send", "--bot", bot.id, "--task", threadId, "--text", "THINK_ON_THE_BACKUP");
    expect((await control("wait", "--bot", bot.id, "--task", threadId, "--timeout", "30")).status).toBe("settled");
    const { argv } = backupReceipt();
    expect(argv[argv.indexOf("--effort") + 1]).toBe("high");
    expect((await saved()).tasks.find((task: any) => task.threadId === threadId).modelSelection).toEqual({ ...backup, effort: "high" });
  });
}, 90_000);

it("keeps a Set me up request a setup turn on the backup, and an edit of it too", async () => {
  await onSharedServer({}, async ({ api, control, calls, backupPrompts, backupReceipt, evidence }) => {
    const { bot } = await control("new-bot", "--name", "Recover setup");
    const threadId = bot.activeTaskId;
    const route = `/api/bots/${bot.id}/tasks/${threadId}`;
    const wait = () => control("wait", "--bot", bot.id, "--task", threadId, "--timeout", "30");
    const userText = (prompt: unknown) => JSON.stringify(prompt);
    await api("PATCH", route, { modelSelection: primary, updateBotDefault: true });
    await api("POST", `/api/bots/${bot.id}/setup-request`, { threadId });
    await control("send", "--bot", bot.id, "--task", threadId, "--text", "sort my inbox every morning");
    expect((await wait()).status).toBe("settled");
    expect(calls().filter((call) => call.method === "initialize.error")).toHaveLength(1);
    expect(backupPrompts()).toHaveLength(1);
    const pressed = backupReceipt();
    expect(pressed.systemPrompt).toContain("The user explicitly asked you to set yourself up");
    expect(userText(pressed.prompt)).toContain("Set yourself up for this job: sort my inbox every morning");
    const messages = async () => (await api("GET", `/api/threads/${threadId}/messages?limit=100`)).messages as any[];
    const line = (await messages()).find((message) => message.role === "user");
    expect(line).toMatchObject({ text: "sort my inbox every morning", setupRequest: true });

    await api("PATCH", route, { modelSelection: primary });
    await api("POST", `/api/bots/${bot.id}/messages/${line.id}/edit`, { text: "sort my inbox and my calendar", threadId }, 202);
    expect((await wait()).status).toBe("settled");
    expect(calls().filter((call) => call.method === "initialize.error")).toHaveLength(2);
    expect(backupPrompts()).toHaveLength(2);
    const edited = backupReceipt();
    expect(edited.systemPrompt).toContain("The user explicitly asked you to set yourself up");
    expect(userText(edited.prompt)).toContain("Set yourself up for this job: sort my inbox and my calendar");
    evidence.push({ pressed, edited, messages: await messages() });
  });
}, 120_000);

it.each([true, false])("uses the ordered bot list only for proven pre-prompt failures and leaves defaults and siblings unchanged (Automatic recovery on: %s)", async (enabled) => {
  await onSharedServer({ enabled }, async ({ api, control, calls, backupPrompts, evidence }) => {
    const { bot } = await control("new-bot", "--name", "Ordered startup fallback");
    const threadId = bot.activeTaskId;
    await api("PATCH", `/api/bots/${bot.id}/tasks/${threadId}`, { modelSelection: primary, updateBotDefault: true });
    const { task: sibling } = await api("POST", `/api/bots/${bot.id}/tasks`, { title: "Unchanged sibling" });
    await api("PATCH", `/api/bots/${bot.id}`, { fallback: [secondary, backup] });
    const text = "ORDERED_STARTUP_ONLY_3F";
    await control("send", "--bot", bot.id, "--task", threadId, "--text", text);
    expect((await control("wait", "--bot", bot.id, "--task", threadId, "--timeout", "30")).status).toBe("settled");
    expect(calls().filter(call => call.method === "initialize.error")).toHaveLength(2);
    expect(calls().filter(call => call.method === "session/prompt")).toHaveLength(0);
    expect(backupPrompts()).toHaveLength(1);
    const after = (await api("GET", "/api/bots")).bots.find((entry: any) => entry.id === bot.id);
    expect(after.modelSelection).toEqual(primary);
    expect(after.tasks.find((task: any) => task.threadId === sibling.threadId).modelSelection).toEqual(primary);
    expect(after.tasks.find((task: any) => task.threadId === threadId)).toMatchObject({ modelSelection: backup, busy: false });
    const { messages } = await control("messages", "--bot", bot.id, "--task", threadId, "--limit", "30");
    expect(messages.filter((message: any) => message.role === "user" && message.text === text)).toHaveLength(1);
    expect(messages.filter((message: any) => message.tool?.name?.startsWith("recovery:"))).toHaveLength(2);
    evidence.push({ after, messages });
  });
}, 90_000);

it.each([
  { name: "disabled and the bot has no backups of its own", failing: "opencodeGo", enabled: false, ownBackups: false, ends: "failed" },
  { name: "partial output", failing: "partialOutput", enabled: true, ownBackups: true, ends: "settled" },
] as const)("does not automatically replay when $name", async ({ failing, enabled, ownBackups, ends }) => {
  const primary = failingAi(failing);
  await onSharedServer({ enabled }, async ({ api, control, calls, backupPrompts }) => {
    const { bot } = await control("new-bot", "--name", "No replay");
    const threadId = bot.activeTaskId;
    await api("PATCH", `/api/bots/${bot.id}/tasks/${threadId}`, { modelSelection: primary, updateBotDefault: true });
    await api("PATCH", `/api/bots/${bot.id}`, { fallback: ownBackups ? [{ instanceId: secondOf(failing), model: primary.model }, backup] : [] });
    await control("send", "--bot", bot.id, "--task", threadId, "--text", "DO_NOT_REPLAY_THIS_9S");
    expect((await control("wait", "--bot", bot.id, "--task", threadId, "--timeout", "30")).status).toBe(ends);
    expect(backupPrompts()).toHaveLength(0);
    expect(calls().filter((call) => call.method.endsWith(".error"))).toHaveLength(1);
    const state = (await api("GET", "/api/bots")).bots.find((entry: any) => entry.id === bot.id);
    expect(state.tasks.find((task: any) => task.threadId === threadId)).toMatchObject({ modelSelection: primary, busy: false });
    const { messages } = await control("messages", "--bot", bot.id, "--task", threadId, "--limit", "20");
    expect(messages.filter((message: any) => message.role === "user" && message.text === "DO_NOT_REPLAY_THIS_9S")).toHaveLength(1);
    expect(messages.some((message: any) => message.tool?.ok === false)).toBe(true);
    expect(messages.some((message: any) => message.tool?.name?.startsWith("recovery:"))).toBe(false);
  });
}, 90_000);

it("leaves a prompt the engine accepted to the provider failover, which carries it on the bot's own backups", async () => {
  const primary = failingAi("acceptsPrompt");
  await onSharedServer({}, async ({ api, control, calls, backupPrompts, evidence }) => {
    const { bot } = await control("new-bot", "--name", "Accepted prompt");
    const threadId = bot.activeTaskId;
    await api("PATCH", `/api/bots/${bot.id}/tasks/${threadId}`, { modelSelection: primary, updateBotDefault: true });
    await api("PATCH", `/api/bots/${bot.id}`, { fallback: [{ instanceId: secondOf("acceptsPrompt"), model: primary.model }, backup] });
    await control("send", "--bot", bot.id, "--task", threadId, "--text", "ACCEPTED_PROMPT_4K");
    await expect.poll(async () => backupPrompts().length, { timeout: 30_000 }).toBe(1);
    expect((await control("wait", "--bot", bot.id, "--task", threadId, "--timeout", "30")).status).toBe("settled");
    expect(calls().filter((call) => call.method === "session/prompt.error")).toHaveLength(2);
    const state = (await api("GET", "/api/bots")).bots.find((entry: any) => entry.id === bot.id);
    expect(state.tasks.find((task: any) => task.threadId === threadId)).toMatchObject({ modelSelection: backup, busy: false });
    expect(state.modelSelection).toEqual(primary);
    const { messages } = await control("messages", "--bot", bot.id, "--task", threadId, "--limit", "30");
    evidence.push({ messages });
    expect(messages.some((message: any) => message.tool?.name?.startsWith("recovery:"))).toBe(false);
    expect(messages.filter((message: any) => message.tool?.name?.startsWith("notice:"))).toEqual([]);
    const asked = messages.findIndex((message: any) => message.role === "user" && message.text === "ACCEPTED_PROMPT_4K");
    expect(messages.slice(asked + 1).filter((message: any) => message.role === "bot" && message.kind === "text").map((message: any) => message.text)).toEqual(["hello from fake claude"]);
  });
}, 90_000);

it("rejects missing or unavailable backup settings through the API without changing the saved recovery choice", async () => {
  await onSharedServer({ enabled: false }, async ({ api, evidence }) => {
    const before = (await api("GET", "/api/config")).automaticRecovery;
    const missing = await api("PUT", "/api/config", { automaticRecovery: { enabled: true } }, 400);
    expect(missing.error).toMatch(/backup|automaticRecovery/i);
    const unavailable = await api("PUT", "/api/config", {
      automaticRecovery: { enabled: true, backup: { instanceId: "missing-fixture-engine", model: "missing-model" } },
    }, 400);
    expect(unavailable.error).toMatch(/unavailable/i);
    expect((await api("GET", "/api/config")).automaticRecovery).toEqual(before);
    const allowed = { enabled: true, backup };
    await api("PUT", "/api/config", { automaticRecovery: allowed });
    expect((await api("GET", "/api/config")).automaticRecovery).toEqual(allowed);
    await api("PUT", "/api/config", { automaticRecovery: { enabled: false } });
    expect((await api("GET", "/api/config")).automaticRecovery).toEqual({ enabled: false });
    evidence.push({ rejectedSettings: [missing, unavailable], acceptedSettings: allowed });
  });
}, 90_000);

it.concurrent("recovers an older thread that never pinned a working folder instead of failing it with a recovery refusal", async () => {
  await onOwnServer({ failing: ["opencodeGo"] }, async ({ api, control, backupPrompts, dataDir, restart, evidence }) => {
    const { bot } = await control("new-bot", "--name", "Older thread");
    const threadId = bot.activeTaskId;
    const route = `/api/bots/${bot.id}/tasks/${threadId}`;
    const wait = () => control("wait", "--bot", bot.id, "--task", threadId, "--timeout", "30");
    await api("PATCH", route, { modelSelection: { ...primary, instanceId: "history" } });
    await control("send", "--bot", bot.id, "--task", threadId, "--text", "EARLIER_WORK_3K");
    expect((await wait()).status).toBe("settled");
    // a thread from before folders were pinned: it already has an engine session, so it pins no folder from here on
    const botsFile = join(dataDir, "bots.json");
    await restart(() => {
      const saved = JSON.parse(readFileSync(botsFile, "utf8"));
      const unpin = (value: any): void => {
        if (Array.isArray(value)) value.forEach(unpin);
        else if (value && typeof value === "object") {
          if (value.threadId === threadId && "cwd" in value) delete value.cwd;
          Object.values(value).forEach(unpin);
        }
      };
      unpin(saved);
      writeFileSync(botsFile, JSON.stringify(saved));
    });
    await api("PATCH", route, { modelSelection: primary, updateBotDefault: true });
    const text = "RECOVER_OLDER_THREAD_5P";
    await control("send", "--bot", bot.id, "--task", threadId, "--text", text);
    const settled = await wait();
    const { messages } = await api("GET", `/api/threads/${threadId}/messages?limit=100`);
    const task = (await api("GET", "/api/bots")).bots.find((entry: any) => entry.id === bot.id).tasks.find((entry: any) => entry.threadId === threadId);
    evidence.push({ settled, messages, task });
    expect(settled.status).toBe("settled");
    expect(backupPrompts()).toHaveLength(1);
    expect(messages.some((message: any) => message.tool?.ok === false)).toBe(false);
    expect(messages.filter((message: any) => message.tool?.name?.startsWith("recovery:"))).toHaveLength(1);
    expect(task).toMatchObject({ modelSelection: backup, busy: false });
  });
}, 120_000);

it.concurrent("recovers a coordinated specialist and returns its result to the Chief exactly once", async () => {
  await onOwnServer({ failing: ["opencodeGo"], scripted: true }, async ({ api, control, calls, dataDir, planPath, evidence }) => {
    const { bot: chief } = await control("new-bot", "--name", "Recovery Chief", "--section", "Leadership");
    const { bot: specialist } = await control("new-bot", "--name", "Recovery specialist", "--section", "Engineering");
    await api("PATCH", `/api/bots/${chief.id}`, {
      chiefOfStaff: true,
    });
    await api("PATCH", `/api/bots/${specialist.id}/tasks/${specialist.activeTaskId}`, {
      modelSelection: primary, updateBotDefault: true,
    });
    const brief = "VERIFY_RECOVERED_SPECIALIST_2W";
    const specialistReply = "SPECIALIST_BACKUP_VERIFIED_3X";
    const finalReply = "Chief received the recovered specialist result";
    writeFileSync(planPath, JSON.stringify({
      [chief.id]: { turns: [
        { steps: [{ arguments: { title: "Work", bot_ids: [specialist.id], request_key: "recovery-check", message: brief } }], reply: "Assigned the recovery check" },
        { expectContextIncludes: [specialistReply], reply: finalReply },
      ] },
      [specialist.id]: { turns: [{ expectContextIncludes: [brief], reply: specialistReply }] },
    }));
    await control("send", "--bot", chief.id, "--task", chief.activeTaskId, "--text", "Ask Engineering to verify this task and report the result.");
    expect((await control("wait", "--bot", chief.id, "--task", chief.activeTaskId, "--timeout", "30")).status).toBe("settled");
    const nodes = readHandoffs(dataDir);
    evidence.push({ nodes });
    expect(nodes).toHaveLength(2);
    expect(nodes.every((node) => node.status === "completed" && node.reported)).toBe(true);
    const child = nodes.find((node) => node.botId === specialist.id)!;
    expect(child.result).toBe(specialistReply);
    expect(nodes.find((node) => node.botId === chief.id)!.executions).toBe(2);
    const turns = jsonLines(`${planPath}.evidence.jsonl`);
    expect(turns.filter((turn) => turn.botId === chief.id)).toHaveLength(2);
    expect(turns.filter((turn) => turn.botId === specialist.id)).toHaveLength(1);
    expect(turns.find((turn) => turn.botId === specialist.id)).toMatchObject({
      threadId: child.threadId, model: backup.model, permissionMode: "bypassPermissions",
    });
    expect(calls().filter((call) => call.method === "initialize.error")).toHaveLength(1);
    expect(calls().some((call) => call.method === "session/prompt")).toBe(false);
    const chiefMessages = (await api("GET", `/api/threads/${chief.activeTaskId}/messages?limit=100`)).messages as any[];
    expect(chiefMessages.filter((message) => message.text === finalReply)).toHaveLength(1);
    expect(chiefMessages.filter((message) => message.botJob?.id === child.id && message.botJob.state === "replied")).toHaveLength(1);
    const specialistMessages = (await api("GET", `/api/threads/${child.threadId}/messages?limit=100`)).messages as any[];
    evidence.push({ chiefMessages, specialistMessages, turns });
    expect(specialistMessages.filter((message) => message.text === specialistReply)).toHaveLength(1);
    expect(specialistMessages.filter((message) => message.jobPart?.id === child.id && message.jobPart.part === "request" && message.text?.includes(brief))).toHaveLength(1);
    expect(specialistMessages.filter((message) => message.tool?.name?.startsWith("recovery:"))).toHaveLength(1);
    const fleet = await api("GET", "/api/bots");
    const after = fleet.bots.find((bot: any) => bot.id === specialist.id);
    expect(after.modelSelection).toEqual(primary);
    expect(after.tasks.find((task: any) => task.threadId === child.threadId)).toMatchObject({ modelSelection: backup, busy: false });
    expect(fleet.bots.find((bot: any) => bot.id === chief.id)).toMatchObject({ busy: false, waitingForTeammates: false });
    await control("messages", "--bot", chief.id, "--task", chief.activeTaskId, "--limit", "20");
    await control("messages", "--bot", specialist.id, "--task", child.threadId, "--limit", "20");
  });
}, 90_000);

it.concurrent("stops after one failed backup instead of looping between engines", async () => {
  await onOwnServer({ failing: ["opencodeGo"], backupFails: true }, async ({ api, control, calls, backupPrompts }) => {
    const { bot } = await control("new-bot", "--name", "One backup attempt");
    const threadId = bot.activeTaskId;
    await api("PATCH", `/api/bots/${bot.id}/tasks/${threadId}`, { modelSelection: primary, updateBotDefault: true });
    await control("send", "--bot", bot.id, "--task", threadId, "--text", "ONLY_ONE_BACKUP_4T");
    expect((await control("wait", "--bot", bot.id, "--task", threadId, "--timeout", "30")).status).toBe("failed");
    expect(backupPrompts()).toHaveLength(1);
    expect(calls().filter((call) => call.method === "initialize.error")).toHaveLength(1);
    const { messages } = await control("messages", "--bot", bot.id, "--task", threadId, "--limit", "20");
    expect(messages.filter((message: any) => message.role === "user" && message.text === "ONLY_ONE_BACKUP_4T")).toHaveLength(1);
    expect(messages.map((message: any) => message.tool).filter((tool: any) => tool?.ok === false))
      .toEqual([{ name: "error: Not logged in · Please run /login", ok: false, setup: true }]);
  });
}, 90_000);

it.concurrent.each(["workspace", "bot"])("uses the configured %s backup when Claude refuses a turn because it is signed out", async scope => {
  await onOwnServer({ failing: ["opencodeGo"], backupFails: true, codexBackup: true }, async ({ api, control, backupPrompts, evidence }) => {
    const healthy = { instanceId: "codex", model: "gpt-fake-default" };
    await api("PUT", "/api/config", { automaticRecovery: { enabled: true, backup: healthy } });
    const { bot } = await control("new-bot", "--name", "Signed out primary");
    const threadId = bot.activeTaskId;
    await api("PATCH", `/api/bots/${bot.id}/tasks/${threadId}`, {
      modelSelection: backup, updateBotDefault: true,
    });
    if (scope === "bot") await api("PATCH", `/api/bots/${bot.id}`, {
      fallback: [{ ...backup, model: "claude-opus-5" }, healthy],
    });
    const { task: sibling } = await api("POST", `/api/bots/${bot.id}/tasks`, { title: "Sibling keeps Claude" });
    const text = "RECOVER_SIGNED_OUT_CLAUDE_7A";
    await control("send", "--bot", bot.id, "--task", threadId, "--text", text);
    const wait = await control("wait", "--bot", bot.id, "--task", threadId, "--timeout", "30");
    await control("messages", "--bot", bot.id, "--task", threadId, "--limit", "30");
    const { messages } = await api("GET", `/api/threads/${threadId}/messages?limit=100`);
    const after = (await api("GET", "/api/bots")).bots.find((entry: any) => entry.id === bot.id);
    evidence.push({ wait, messages, after });
    expect(wait.status).toBe("settled");
    expect(backupPrompts()).toHaveLength(1);
    expect(messages.filter((message: any) => message.role === "user" && message.text === text)).toHaveLength(1);
    expect(messages.filter((message: any) => message.tool?.name?.startsWith("recovery:"))).toHaveLength(1);
    expect(messages.find((message: any) => message.tool?.name?.startsWith("recovery:"))?.tool.name).toContain("is signed out");
    expect(messages.some((message: any) => message.tool?.ok === false)).toBe(false);
    expect(messages.find((message: any) => message.role === "user" && message.text === text)?.requestPending).toBe(false);
    expect(messages.findLast((message: any) => message.role === "bot" && message.kind === "text"))
      .toMatchObject({ text: "done from fake codex", turnSucceeded: true });
    expect(after.modelSelection).toEqual(backup);
    expect(after.tasks.find((task: any) => task.threadId === sibling.threadId).modelSelection).toEqual(backup);
    expect(after.tasks.find((task: any) => task.threadId === threadId))
      .toMatchObject({ modelSelection: healthy, busy: false });
  });
}, 90_000);

it.concurrent("preserves the sign-in error when automatic recovery is disabled", async () => {
  await onOwnServer({ failing: ["opencodeGo"], backupFails: true, codexBackup: true }, async ({ api, control }) => {
    await api("PUT", "/api/config", { automaticRecovery: { enabled: false, backup: { instanceId: "codex", model: "gpt-fake-default" } } });
    const { bot } = await control("new-bot", "--name", "Sign in manually");
    await api("PATCH", `/api/bots/${bot.id}/tasks/${bot.activeTaskId}`, { modelSelection: backup });
    await control("send", "--bot", bot.id, "--text", "NO_SIGN_OUT_RECOVERY_4B");
    expect((await control("wait", "--bot", bot.id, "--timeout", "30")).status).toBe("failed");
    const { messages } = await control("messages", "--bot", bot.id, "--limit", "30");
    expect(messages.filter((message: any) => message.tool?.name?.startsWith("recovery:"))).toHaveLength(0);
    expect(messages.map((message: any) => message.tool).filter((tool: any) => tool?.ok === false))
      .toEqual([{ name: "error: Not logged in · Please run /login", ok: false, setup: true }]);
  });
}, 90_000);

it.each(["Stop", "new message"])("does not recover a superseded turn after %s", async (action) => {
  const primary = failingAi("heldStart");
  await onSharedServer({}, async ({ api, control, calls, backupPrompts, failureFile, gateFile }) => {
    const { bot } = await control("new-bot", "--name", "Respect changed intent");
    const threadId = bot.activeTaskId;
    await api("PATCH", `/api/bots/${bot.id}/tasks/${threadId}`, { modelSelection: primary, updateBotDefault: true });
    const pendingSend = control("send", "--bot", bot.id, "--task", threadId, "--text", "SUPERSEDED_WORK_5U");
    await expect.poll(() => calls().some((call) => call.method === "initialize"), { timeout: 20_000 }).toBe(true);
    if (action === "Stop") await control("interrupt", "--bot", bot.id, "--task", threadId);
    else await control("send", "--bot", bot.id, "--task", threadId, "--text", "NEW_INTENT_6V");
    rmSync(failureFile);
    writeFileSync(gateFile, "release");
    await pendingSend;
    if (action === "Stop") await control("send", "--bot", bot.id, "--task", threadId, "--text", "NEW_INTENT_6V");
    const state = async () => (await api("GET", "/api/bots")).bots.find((entry: any) => entry.id === bot.id);
    await expect.poll(() => calls().filter((call) => call.method === "session/prompt.result").length, { timeout: 20_000 }).toBe(1);
    expect((await control("wait", "--bot", bot.id, "--task", threadId, "--timeout", "30")).status).toBe("settled");
    expect(backupPrompts()).toHaveLength(0);
    expect((await state()).tasks.find((task: any) => task.threadId === threadId)).toMatchObject({ modelSelection: primary, busy: false });
    const { messages } = await control("messages", "--bot", bot.id, "--task", threadId, "--limit", "20");
    for (const text of ["SUPERSEDED_WORK_5U", "NEW_INTENT_6V"]) {
      expect(messages.filter((message: any) => message.role === "user" && message.text === text)).toHaveLength(1);
    }
  });
}, 90_000);
