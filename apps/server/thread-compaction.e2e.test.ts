import { spawn, type ChildProcess } from "node:child_process";
import { closeSync, mkdtempSync, openSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vite-plus/test";
import { launchVerificationServer, runControlTako, verificationServerArgs, verificationServerEnvironment } from "../../scripts/control-tako.ts";
import { waitForExit } from "./testing/cleanup.ts";
import { MOVED_CLOCK, movedClock } from "./testing/moved-clock.ts";

const POLL = { timeout: 30_000 };
const COMPACTS_BEFORE_THE_CACHE_EXPIRES_MS = 2 * 60_000, LATE_AT_MOST_MS = 30_000, WELL_BEFORE_MS = 30_000, AN_HOUR_MS = 60 * 60_000;

async function withWorkerThread(env: NodeJS.ProcessEnv, test: (f: Awaited<ReturnType<typeof open>>) => Promise<void>) {
  const scratch = mkdtempSync(join(tmpdir(), "tako-thread-compaction-"));
  const fixture = await launchVerificationServer({
    ...process.env, FAKE_CLAUDE_CACHE_TTL: "1h", FAKE_CLAUDE_CACHE_READ_TOKENS: "250000",
    FAKE_CLAUDE_DUMP_DIR: scratch, FAKE_CLAUDE_PROMPTS: join(scratch, "prompts.jsonl"), ...env,
  }, undefined, undefined, undefined, { scripted: true });
  try {
    await test(await open(fixture, scratch));
  } finally {
    await fixture.close();
    rmSync(scratch, { recursive: true, force: true });
  }
}

async function open(fixture: Awaited<ReturnType<typeof launchVerificationServer>>, scratch: string) {
  const { url, dataDir } = fixture.info;
  const call = async (method: string, path: string, body?: unknown) => {
    const response = await fetch(`${url}${path}`, { method, headers: { "content-type": "application/json", origin: url }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: response.status, body: await response.json() as any };
  };
  const cli = (...args: string[]) => runControlTako([...args, "--url", url]) as Promise<any>;
  const { bot } = await cli("new-bot", "--name", "Builder");
  const plan = (closing: string) => writeFileSync(join(dataDir, "room-plan.json"), JSON.stringify({ [bot.id]: { script: [
    { key: "work", match: ["WORKER_ASK"], reply: "Done." },
    { key: "open", match: ["MAIN_ASK open"], steps: [{ tool: "start_thread", arguments: { title: "Export job", message: "WORKER_ASK build the export." } }], reply: "Opened a job." },
    { key: "close", match: ["MAIN_ASK close"], steps: [{ tool: "close_thread", arguments: { thread_id: closing } }], reply: "Closed the job." },
    { key: "rest", match: [], repeat: true, reply: "Done." },
  ] } }));
  plan("");
  const tasks = async () => (await call("GET", "/api/bots")).body.bots.find((one: any) => one.id === bot.id).tasks as any[];
  const messages = async (threadId: string) => (await call("GET", `/api/threads/${threadId}/messages?limit=200`)).body.messages as any[];
  const settled = () => expect.poll(async () => (await tasks()).some((task) => task.busy), POLL).toBe(false);
  const main = bot.activeTaskId as string;
  await cli("send", "--bot", bot.id, "--task", main, "--text", "MAIN_ASK open a job for the export.");
  await expect.poll(async () => (await tasks()).some((task) => task.title === "Export job"), POLL).toBe(true);
  const worker = (await tasks()).find((task) => task.title === "Export job").threadId as string;
  await expect.poll(async () => (await messages(worker)).some((m) => m.role === "bot" && m.kind === "text"), POLL).toBe(true);
  await settled();
  plan(worker);
  await cli("send", "--bot", bot.id, "--task", main, "--text", "MAIN_ASK close the export job.");
  await expect.poll(async () => (await tasks()).find((task) => task.threadId === worker).closedBy, POLL).toBeDefined();
  const answeredReport = (rows: any[]) => rows.slice(rows.findIndex((m) => m.role === "user" && m.text?.startsWith("#Export job finished")) + 1 || rows.length).some((m) => m.role === "bot" && m.kind === "text");
  await expect.poll(async () => answeredReport(await messages(main)), POLL).toBe(true);
  await settled();
  const prompts = () => readFileSync(join(scratch, "prompts.jsonl"), "utf8").trim().split("\n").map((line) => JSON.stringify(JSON.parse(line)));
  const launches = () => readdirSync(scratch).filter((name) => /^dump-\d+\.json$/u.test(name)).map((name) => JSON.parse(readFileSync(join(scratch, name), "utf8")) as { env: Record<string, string>; cwd: string });
  const task = async (threadId: string) => (await tasks()).find((one) => one.threadId === threadId);
  const userIds = async (threadId: string) => (await messages(threadId)).filter((m) => m.role === "user").map((m) => m.id);
  return { clock: movedClock(dataDir), bot, main, worker, call, messages, settled, prompts, launches, task, userIds };
}

it("the bot's own chat and its worker thread compact in their engine on /compact, and both launch Claude the same way, free to compact on its own", () => withWorkerThread({}, async (f) => {
  const compactionEnv = (threadId: string) => f.launches().filter((launch) => launch.cwd.includes(threadId))
    .map((launch) => Object.fromEntries(Object.entries(launch.env).filter(([name]) => /COMPACT/.test(name))));
  expect(compactionEnv(f.main)).toEqual([{}]);
  expect(compactionEnv(f.worker)).toEqual(compactionEnv(f.main));
  expect((await f.task(f.worker)).cacheExpiresAt).toBeGreaterThan(Date.now() + 50 * 60_000);
  expect((await f.task(f.main)).cacheExpiresAt).toBeGreaterThan(Date.now() + 50 * 60_000);

  expect(await f.call("POST", `/api/bots/${f.bot.id}/compact`, { threadId: f.main })).toEqual({ status: 200, body: { ok: true, threadId: f.main, how: "native" } });
  await expect.poll(async () => (await f.messages(f.main)).filter((m) => m.kind === "compacted").map((m) => m.compacted.state), POLL).toEqual(["done"]);
  await f.settled();
  expect((await f.task(f.main)).usage.context.tokens).toBe(30_000);

  expect((await f.call("POST", `/api/bots/${f.bot.id}/read`, { threadId: f.worker })).status).toBe(200);
  const before = await f.task(f.worker), userIdsBefore = await f.userIds(f.worker);
  expect(before.closedBy).toBeDefined();
  expect(await f.call("POST", `/api/bots/${f.bot.id}/compact`, { threadId: f.worker, focus: "the export path" })).toEqual({ status: 200, body: { ok: true, threadId: f.worker, how: "native" } });
  await expect.poll(async () => (await f.messages(f.worker)).filter((m) => m.kind === "compacted").map((m) => m.compacted.state), POLL).toEqual(["done"]);
  await f.settled();

  const after = await f.messages(f.worker);
  const divider = after.find((m) => m.kind === "compacted").compacted;
  expect(divider).toMatchObject({ tokensBefore: 250_000, tokensAfter: 30_000 });
  expect(divider.summary).toContain("FAKE_COMPACT_SUMMARY keeping the export path");
  expect(divider.summary).not.toContain("If you need specific details");
  expect(after.slice(after.findIndex((m) => m.kind === "compacted"))).toHaveLength(1);
  expect(await f.userIds(f.worker)).toEqual(userIdsBefore);
  expect(await f.task(f.worker)).toMatchObject({ unread: false, closedBy: before.closedBy });
  expect(f.prompts().filter((prompt) => prompt.includes("/compact"))).toEqual(['"content":"/compact"', '"content":"/compact the export path"'].map((frame) => expect.stringContaining(frame)));
  expect((await f.task(f.worker)).usage.context.tokens).toBe(30_000);
}), 180_000);

it("a compaction divider the server was killed under reads as stopped after the next start", async () => {
  const fixture = await launchVerificationServer({ ...process.env, FAKE_CLAUDE_COMPACT_MS: "20000" });
  const { url, dataDir, logPath } = fixture.info;
  let rebooted: ChildProcess | undefined;
  try {
    const call = async (method: string, path: string, body?: unknown) => (await fetch(`${url}${path}`, { method, headers: { "content-type": "application/json", origin: url }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })).json() as Promise<any>;
    const { bot } = await runControlTako(["new-bot", "--name", "Builder", "--url", url]) as any;
    const threadId = bot.activeTaskId as string;
    const dividers = async () => (await call("GET", `/api/threads/${threadId}/messages?limit=200`)).messages.filter((m: any) => m.kind === "compacted").map((m: any) => m.compacted.state);
    await runControlTako(["send", "--bot", bot.id, "--task", threadId, "--text", "Hello.", "--url", url]);
    await expect.poll(async () => (await call("GET", "/api/bots")).bots.find((one: any) => one.id === bot.id).tasks.some((task: any) => task.busy), POLL).toBe(false);
    void call("POST", `/api/bots/${bot.id}/compact`, { threadId }).catch(() => {});
    await expect.poll(dividers, { ...POLL, interval: 20 }).toEqual(["running"]);
    await waitForExit(fixture.child, { signal: "SIGKILL" });

    const log = openSync(logPath, "a", 0o600);
    const env = verificationServerEnvironment({}, dataDir, Number(new URL(url).port));
    rebooted = spawn(process.execPath, verificationServerArgs(env), { cwd: fileURLToPath(new URL("../..", import.meta.url)), env, stdio: ["ignore", log, log] });
    closeSync(log);
    await expect.poll(async () => { try { return (await fetch(`${url}/api/health`, { signal: AbortSignal.timeout(1_000) })).ok; } catch { return false; } }, POLL).toBe(true);
    expect(await dividers()).toEqual(["stopped"]);
  } finally {
    await waitForExit(rebooted, { signal: "SIGTERM" });
    await fixture.close();
  }
}, 120_000);

it("an idle chat or worker thread over 200k compacts once before its cache expires, with no message of its own", () => withWorkerThread(MOVED_CLOCK, async (f) => {
  const userIdsBefore = { main: await f.userIds(f.main), worker: await f.userIds(f.worker) };
  const dividers = async (threadId: string) => (await f.messages(threadId)).filter((m) => m.kind === "compacted");
  const dueAt = async (threadId: string) => ({ threadId, at: (await f.task(threadId)).cacheExpiresAt - COMPACTS_BEFORE_THE_CACHE_EXPIRES_MS });
  const inOrder = (await Promise.all([f.main, f.worker].map(dueAt))).sort((a, b) => a.at - b.at);
  await f.clock.moveTo(inOrder[0]!.at - WELL_BEFORE_MS);
  await f.settled();
  expect([...await dividers(f.main), ...await dividers(f.worker)]).toEqual([]);
  for (const due of inOrder) {
    await f.clock.happensBy(due.at, LATE_AT_MOST_MS, async () => expect((await dividers(due.threadId)).map((m) => m.compacted.state)).toEqual(["done"]));
  }
  await f.settled();
  await f.clock.moveOn(AN_HOUR_MS);
  await f.settled();

  for (const threadId of [f.main, f.worker]) expect((await f.messages(threadId)).filter((m) => m.kind === "compacted")).toHaveLength(1);
  expect({ main: await f.userIds(f.main), worker: await f.userIds(f.worker) }).toEqual(userIdsBefore);
  expect(f.prompts().filter((prompt) => prompt.includes('"content":"/compact"'))).toHaveLength(2);
}), 180_000);

it("an archived bot's chats over 200k are not compacted when idle", () => withWorkerThread(MOVED_CLOCK, async (f) => {
  const compactions = async (threadId: string) => (await f.messages(threadId)).filter((m) => m.kind === "compacted").length;
  expect(await compactions(f.main)).toBe(0);
  expect((await f.call("PATCH", `/api/bots/${f.bot.id}`, { hidden: true, chiefOfStaff: false })).status).toBe(200);
  await f.clock.moveOn(AN_HOUR_MS);
  await f.settled();
  expect([await compactions(f.main), await compactions(f.worker)]).toEqual([0, 0]);
  expect(f.prompts().filter((prompt) => prompt.includes('"content":"/compact"'))).toEqual([]);
}), 180_000);

it("a chat says how full it is while its turn runs, drops to unknown after a compaction without a size, and keeps the last number over a restart", async () => {
  const gates = mkdtempSync(join(tmpdir(), "tako-live-context-")), release = join(gates, "release");
  const holds = (tokens: number) => ({ frame: { type: "assistant", message: { id: `call-${tokens}`, content: [{ type: "text", text: `Read ${tokens}.` }], usage: { input_tokens: tokens, output_tokens: 5 } } } });
  const compacted = (metadata: object) => ({ frame: { type: "system", subtype: "compact_boundary", compact_metadata: { trigger: "auto", ...metadata } } });
  const fixture = await launchVerificationServer({ ...process.env, FAKE_CLAUDE_RELEASE: release, FAKE_CLAUDE_SCRIPT: JSON.stringify([
    holds(120_000), { waitMs: 3_000 }, compacted({ pre_tokens: 120_000 }), { waitMs: 3_000 }, holds(50_000), { waitMs: 3_000 },
    compacted({ pre_tokens: 50_000, post_tokens: 30_000 }), { untilRelease: true }, holds(31_000),
  ]) });
  const { url, dataDir, logPath } = fixture.info;
  let rebooted: ChildProcess | undefined;
  try {
    const { bot } = await runControlTako(["new-bot", "--name", "Builder", "--url", url]) as any;
    const context = async () => ((await (await fetch(`${url}/api/bots`)).json()) as any).bots.find((one: any) => one.id === bot.id).tasks
      .find((one: any) => one.threadId === bot.activeTaskId).usage?.context;
    await runControlTako(["send", "--bot", bot.id, "--task", bot.activeTaskId, "--text", "Read it all.", "--url", url]);
    for (const tokens of [120_000, undefined, 50_000, 30_000]) {
      await expect.poll(async () => (await context())?.tokens, { ...POLL, interval: 50 }).toBe(tokens);
    }
    expect((await context()).window).toBeGreaterThan(0);

    const savedTokens = () => JSON.parse(readFileSync(join(dataDir, "bots.json"), "utf8")).flatMap((one: any) => one.tasks ?? []).find((one: any) => one.threadId === bot.activeTaskId).usage?.context?.tokens;
    await expect.poll(savedTokens, POLL).toBe(30_000);
    await waitForExit(fixture.child, { signal: "SIGKILL" });
    const log = openSync(logPath, "a", 0o600);
    const env = verificationServerEnvironment({ FAKE_CLAUDE_RELEASE: release }, dataDir, Number(new URL(url).port));
    rebooted = spawn(process.execPath, verificationServerArgs(env), { cwd: fileURLToPath(new URL("../..", import.meta.url)), env, stdio: ["ignore", log, log] });
    closeSync(log);
    await expect.poll(async () => { try { return (await context())?.tokens; } catch { return undefined; } }, POLL).toBe(30_000);
  } finally {
    await waitForExit(rebooted, { signal: "SIGTERM" });
    await fixture.close();
    rmSync(gates, { recursive: true, force: true });
  }
}, 120_000);
