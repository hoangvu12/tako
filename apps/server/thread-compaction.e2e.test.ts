import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vite-plus/test";
import { launchVerificationServer, runControlDusk } from "../../scripts/control-dusk.ts";

const POLL = { timeout: 30_000 };

async function withWorkerThread(env: NodeJS.ProcessEnv, test: (f: Awaited<ReturnType<typeof open>>) => Promise<void>) {
  const scratch = mkdtempSync(join(tmpdir(), "dusk-thread-compaction-"));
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
  const cli = (...args: string[]) => runControlDusk([...args, "--url", url]) as Promise<any>;
  const { bot } = await cli("new-bot", "--name", "Builder");
  writeFileSync(join(dataDir, "room-plan.json"), JSON.stringify({ [bot.id]: { turns: [
    { steps: [{ tool: "start_thread", arguments: { title: "Export job", message: "WORKER_ASK build the export." } }], reply: "Opened a job." },
    ...Array.from({ length: 6 }, () => ({ reply: "Done." })),
  ] } }));
  const tasks = async () => (await call("GET", "/api/bots")).body.bots.find((one: any) => one.id === bot.id).tasks as any[];
  const messages = async (threadId: string) => (await call("GET", `/api/threads/${threadId}/messages?limit=200`)).body.messages as any[];
  const settled = () => expect.poll(async () => (await tasks()).some((task) => task.busy), POLL).toBe(false);
  const main = bot.activeTaskId as string;
  await cli("send", "--bot", bot.id, "--task", main, "--text", "MAIN_ASK open a job for the export.");
  await expect.poll(async () => (await tasks()).some((task) => task.title === "Export job"), POLL).toBe(true);
  const worker = (await tasks()).find((task) => task.title === "Export job").threadId as string;
  await expect.poll(async () => (await messages(worker)).some((m) => m.role === "bot" && m.kind === "text"), POLL).toBe(true);
  await settled();
  const prompts = () => readFileSync(join(scratch, "prompts.jsonl"), "utf8").trim().split("\n").map((line) => JSON.stringify(JSON.parse(line)));
  const launches = () => readdirSync(scratch).filter((name) => name.startsWith("dump-")).map((name) => JSON.parse(readFileSync(join(scratch, name), "utf8")) as { env: Record<string, string>; cwd: string });
  const task = async (threadId: string) => (await tasks()).find((one) => one.threadId === threadId);
  return { bot, main, worker, call, messages, settled, prompts, launches, task };
}

it("a worker thread compacts in its engine on /compact and Claude compacts it on its own; the bot's own chat does neither", () => withWorkerThread({}, async (f) => {
  const launchedIn = (threadId: string) => f.launches().filter((launch) => launch.cwd.includes(threadId)).map((launch) => launch.env.DISABLE_AUTO_COMPACT ?? "unset");
  expect(launchedIn(f.main)).toEqual(["1"]);
  expect(launchedIn(f.worker)).toEqual(["unset"]);
  expect((await f.task(f.worker)).cacheExpiresAt).toBeGreaterThan(Date.now() + 50 * 60_000);
  expect((await f.task(f.main)).cacheExpiresAt).toBeUndefined();

  expect(await f.call("POST", `/api/bots/${f.bot.id}/compact`, { threadId: f.main })).toMatchObject({ status: 409, body: { code: "not_a_thread" } });
  expect(await f.call("POST", `/api/bots/${f.bot.id}/compact`, { threadId: f.worker, focus: "the export path" })).toEqual({ status: 200, body: { ok: true, threadId: f.worker, how: "native" } });
  await expect.poll(async () => (await f.messages(f.worker)).filter((m) => m.kind === "compacted").map((m) => m.compacted.state), POLL).toEqual(["done"]);
  await f.settled();

  const after = await f.messages(f.worker);
  const divider = after.find((m) => m.kind === "compacted").compacted;
  expect(divider).toMatchObject({ tokensBefore: 250_000, tokensAfter: 30_000 });
  expect(divider.summary).toContain("FAKE_COMPACT_SUMMARY keeping the export path");
  expect(divider.summary).not.toContain("If you need specific details");
  expect(after.slice(after.findIndex((m) => m.kind === "compacted"))).toHaveLength(1);
  expect(f.prompts().filter((prompt) => prompt.includes("/compact"))).toEqual([expect.stringContaining('"content":"/compact the export path"')]);
  expect((await f.task(f.worker)).usage.context.tokens).toBe(30_000);
  expect((await f.messages(f.main)).some((m) => m.kind === "compacted")).toBe(false);
}), 180_000);

it("an idle worker thread over 200k compacts once before its cache expires, with no message of its own", () => withWorkerThread({ DUSK_IDLE_COMPACT_AFTER_MS: "1500" }, async (f) => {
  await expect.poll(async () => (await f.messages(f.worker)).filter((m) => m.kind === "compacted").map((m) => m.compacted.state), POLL).toEqual(["done"]);
  await f.settled();
  await new Promise((resolve) => setTimeout(resolve, 4_000));

  expect((await f.messages(f.worker)).filter((m) => m.kind === "compacted")).toHaveLength(1);
  expect((await f.messages(f.worker)).some((m) => m.role === "user" && String(m.text).includes("/compact"))).toBe(false);
  expect(f.prompts().filter((prompt) => prompt.includes('"content":"/compact"'))).toHaveLength(1);
  expect((await f.messages(f.main)).some((m) => m.kind === "compacted")).toBe(false);
}), 180_000);
