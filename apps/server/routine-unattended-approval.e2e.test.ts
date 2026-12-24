import { randomUUID } from "node:crypto";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { connect, type Socket } from "node:net";
import { join } from "node:path";
import { afterEach, expect, it } from "vite-plus/test";

import { launchVerificationServer, runControlDusk, type VerificationServer } from "../../scripts/control-dusk.ts";
import { hostTimeout } from "./testing/host-timeout.ts";
import { openSse, type SseRecorder } from "./testing/sse.ts";

let fixture: VerificationServer | undefined;
let events: SseRecorder | undefined;
const sockets: Socket[] = [];
afterEach(async () => {
  for (const socket of sockets.splice(0)) socket.destroy();
  events?.close();
  await fixture?.close();
});

async function setup() {
  fixture = await launchVerificationServer({ ...process.env, DUSK_TEST_APPROVAL_CLOCK: "1", FAKE_CLAUDE_MODE: "hang" });
  const { url, dataDir } = fixture.info;
  const dump = join(dataDir, "claude-turn.json");
  const api = async (method: string, path: string, body?: unknown) => {
    const response = await fetch(url + path, { method, headers: { "content-type": "application/json", origin: url }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const value = await response.json() as any;
    expect(response.status, `${method} ${path}: ${JSON.stringify(value)}`).toBeLessThan(300);
    return value;
  };
  const bot = (await runControlDusk(["new-bot", "--name", "Inbox bot", "--url", url]) as any).bot;
  // Each launch writes where the test can find its permission broker.
  const wrapper = join(dataDir, "claude-dumping.mjs");
  writeFileSync(wrapper, [
    "#!/usr/bin/env node",
    `process.env.FAKE_CLAUDE_DUMP = ${JSON.stringify(dump)};`,
    `await import(${JSON.stringify(new URL("./testing/fake-claude-cli.ts", import.meta.url).href)});`,
  ].join("\n"), { mode: 0o700 });
  await api("PATCH", "/api/instances/claude", { cli: wrapper });
  await api("PATCH", `/api/bots/${bot.id}`, { approvalMode: "ask" });
  const { routine } = await api("POST", "/api/routines", {
    name: "Inbox brief", prompt: "Search my inbox and summarise it.", botId: bot.id, timeoutMinutes: 5,
    schedule: { type: "cron", expression: "0 7 * * *", timeZone: "Europe/London" },
  });
  const run = async () => (await api("GET", "/api/routines")).runs.find((candidate: any) => candidate.routineId === routine.id);
  const askIn = async (start: () => Promise<unknown>, tool: string) => {
    rmSync(dump, { force: true });
    await start();
    await expect.poll(() => existsSync(dump), { timeout: hostTimeout(15_000) }).toBe(true);
    const launch = JSON.parse(readFileSync(dump, "utf8"));
    expect(launch.argv).toContain("--permission-prompt-tool");
    const socket = connect(launch.askSocket);
    sockets.push(socket);
    await new Promise<void>((resolve, reject) => { socket.once("connect", resolve); socket.once("error", reject); });
    let heard = "";
    socket.on("data", (chunk) => { heard += String(chunk); });
    socket.write(`${JSON.stringify({ t: "ask", id: randomUUID(), tool, input: { queries: [{ use_case: "read my inbox" }] } })}\n`);
    return () => heard;
  };
  const cardIn = async (threadId: string, tool: string) =>
    ((await api("GET", `/api/threads/${threadId}/messages?limit=100`)).messages as any[]).findLast((message) => message.card?.tool === tool);
  return { url, dataDir, api, bot, routine, run, askIn, cardIn };
}

it("waits for the person, tells them at once, and stops saying nobody answered the approval when it went unanswered", async () => {
  const { url, dataDir, api, bot, routine, run, askIn, cardIn } = await setup();
  events = await openSse(`${url}/api/events`, { origin: url });
  const notified = () => events!.frames.filter((frame) => frame.kind === "notify").map((frame) => frame.notification as { kind: string; title: string; body: string });

  await askIn(() => api("POST", `/api/routines/${routine.id}/run`), "mcp__apps__find_app_actions");

  await expect.poll(run, { timeout: hostTimeout(15_000) }).toMatchObject({ status: "waiting", attention: "Waiting for your approval to use find_app_actions" });
  await expect.poll(notified, { timeout: hostTimeout(15_000) }).toContainEqual(expect.objectContaining({
    kind: "approval", title: "Inbox bot needs approval", body: "Inbox brief: Waiting for your approval to use find_app_actions",
  }));
  const waiting = await run();
  const chat = async () => (await api("GET", `/api/threads/${waiting.resultsThreadId}/messages?limit=100`)).messages as any[];
  expect(waiting.threadId).toBe(waiting.resultsThreadId);
  const card = await cardIn(waiting.threadId, "mcp__apps__find_app_actions");
  expect(card).toMatchObject({ card: { requestType: "permission" } });
  expect(card.automation).toBeUndefined();

  // Nobody answers: the broker's own deadline passes.
  writeFileSync(join(dataDir, "expire-approvals"), "");
  const stopped = "Stopped: nobody answered the approval to use find_app_actions";
  await expect.poll(run, { timeout: hostTimeout(15_000) }).toMatchObject({ status: "failed", error: stopped });
  await expect.poll(notified, { timeout: hostTimeout(15_000) }).toContainEqual(expect.objectContaining({ kind: "routine-failed", body: `Inbox brief: ${stopped}` }));
  await expect.poll(async () => (await chat()).find((message) => message.id === card.id)?.card?.answered, { timeout: hostTimeout(15_000) }).toBeTruthy();
  await expect.poll(async () => (await api("GET", "/api/bots")).bots.find((candidate: any) => candidate.id === bot.id)?.busy, { timeout: hostTimeout(15_000) }).toBe(false);
  // the run ran in the bot's own chat, so its one failure line lands there too, once that chat is free
  await expect.poll(async () => (await chat()).filter((message) => message.automation), { timeout: hostTimeout(15_000) })
    .toEqual([expect.objectContaining({ text: `This run didn't finish: ${stopped}`, automation: expect.objectContaining({ failed: true }) })]);
}, hostTimeout(90_000));

it("keeps a run's approval open for 30 minutes and a chat's for the engine's 15, then says it expired", async () => {
  const { dataDir, api, bot, routine, run, askIn, cardIn } = await setup();
  const { bot: desk } = await api("POST", "/api/bots", { name: "Desk bot" });
  await api("PATCH", `/api/bots/${desk.id}`, { approvalMode: "ask" });
  await askIn(() => api("POST", `/api/bots/${desk.id}/messages`, { text: "Read my inbox.", threadId: desk.threadId }), "mcp__apps__chat_action");
  await askIn(() => api("POST", `/api/routines/${routine.id}/run`), "mcp__apps__run_action");
  await expect.poll(run, { timeout: hostTimeout(15_000) }).toMatchObject({ status: "waiting" });

  writeFileSync(join(dataDir, "expire-approvals"), "29");
  await expect.poll(async () => (await cardIn(desk.threadId, "mcp__apps__chat_action"))?.card, { timeout: hostTimeout(15_000) }).toMatchObject({ expired: true });
  expect((await cardIn(bot.activeTaskId, "mcp__apps__run_action")).card.answered).toBeUndefined();
  expect(await run()).toMatchObject({ status: "waiting" });

  writeFileSync(join(dataDir, "expire-approvals"), "30");
  await expect.poll(async () => (await cardIn(bot.activeTaskId, "mcp__apps__run_action")).card, { timeout: hostTimeout(15_000) }).toMatchObject({ answered: "deny", expired: true });
  await expect.poll(run, { timeout: hostTimeout(15_000) }).toMatchObject({ status: "failed" });
}, hostTimeout(90_000));

it("closes a run's approval as expired when the person writes in the chat instead, and tells the bot", async () => {
  const { api, bot, routine, run, askIn, cardIn } = await setup();
  const heard = await askIn(() => api("POST", `/api/routines/${routine.id}/run`), "mcp__apps__run_action");
  await expect.poll(run, { timeout: hostTimeout(15_000) }).toMatchObject({ status: "waiting" });

  await api("POST", `/api/bots/${bot.id}/messages`, { text: "Leave the inbox for today.", threadId: bot.activeTaskId });
  expect((await cardIn(bot.activeTaskId, "mcp__apps__run_action")).card).toMatchObject({ answered: "deny", expired: true });
  await expect.poll(heard, { timeout: hostTimeout(15_000) }).toMatch(/"behavior":"deny".*wrote in the chat instead/);
  await expect.poll(run, { timeout: hostTimeout(15_000) }).not.toMatchObject({ status: "waiting" });
}, hostTimeout(90_000));
