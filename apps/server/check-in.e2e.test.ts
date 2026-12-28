import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vite-plus/test";

import type { CheckInLook, CheckInView } from "../../packages/shared/check-in.ts";
import { startFakeApps, type FakeApps } from "./testing/fake-apps.ts";
import { FakeGoogle } from "./testing/fake-google.ts";
import { launchRestartableServer, type RestartableServer } from "./testing/restartable-server.ts";

const HOUR = 3_600_000, DAY = 24 * HOUR;
const offset = (10 - new Date().getUTCHours() + 24) % 24;
const ZONE_WHERE_IT_IS_10_AM = `Etc/GMT${offset > 14 ? `+${24 - offset}` : `-${offset}`}`;

const scratch = mkdtempSync(join(tmpdir(), "check-in-"));
const callsFile = join(scratch, "calls.json"), dump = join(scratch, "dump.json"), release = join(scratch, "release"), prompts = join(scratch, "prompts.jsonl");
const google = new FakeGoogle();
let apps: FakeApps, server: RestartableServer;
let main: { id: string; threadId: string }, planner: { id: string; threadId: string };

async function api(method: string, path: string, body?: unknown, status = 200): Promise<any> {
  const response = await fetch(`${server.url}${path}`, {
    method, headers: { "content-type": "application/json", origin: server.url }, ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const value = await response.json();
  expect(response.status, `${method} ${path}: ${JSON.stringify(value)}`).toBe(status);
  return value;
}
const view = (): Promise<CheckInView> => api("GET", "/api/check-in");
const messages = async (threadId: string): Promise<any[]> => (await api("GET", `/api/threads/${threadId}/messages?limit=200`)).messages;
const said = async () => (await messages(main.threadId)).filter((message) => message.role === "bot" && message.kind === "text").map((message) => message.text);
const threadsOfMain = async (): Promise<string[]> => (await api("GET", "/api/bots?messages=0")).bots.find((bot: any) => bot.id === main.id).tasks.map((task: any) => task.threadId);

const stateFile = () => join(server.dataDir, "check-in.json");
const saved = () => JSON.parse(readFileSync(stateFile(), "utf8"));

async function restart(change: (state: any) => void = () => {}): Promise<void> {
  await server.stop();
  const state = saved();
  state.slotsHandledUntil = Date.now() - 4 * HOUR;
  change(state);
  writeFileSync(stateFile(), JSON.stringify(state));
  await server.start();
}
async function nextLook(change?: (state: any) => void): Promise<CheckInLook> {
  const before = (await view()).looks[0]?.id;
  await restart(change);
  await expect.poll(async () => (await view()).looks[0]?.id, { timeout: 30_000 }).not.toBe(before);
  return (await view()).looks[0]!;
}
async function write(bot: { id: string; threadId: string }, text: string): Promise<void> {
  const replies = async () => (await messages(bot.threadId)).filter((message) => message.role === "bot" && message.kind === "text").length;
  const before = await replies();
  await api("POST", `/api/bots/${bot.id}/messages`, { threadId: bot.threadId, text }, 202);
  await expect.poll(replies, { timeout: 30_000 }).toBeGreaterThan(before);
}
const NOTHING_SAID = { tell: [], never: [], quiet: null };
const inALook = (calls: Array<Record<string, unknown>>) => writeFileSync(callsFile, JSON.stringify(calls.map((call) => ({ ...call, for: "your check-in" }))));
const tell = (text: string, about: string, more = {}) => ({ name: "check_in_message", server: "agents", input: { text, about, ...more } });
const app = (id: string, action: string, input: Record<string, unknown>) => ({ name: "run_app_action", server: "apps", input: { app: id, action, input } });

beforeAll(async () => {
  apps = await startFakeApps();
  apps.answer = (call) => (call.action === "custom_api_call" ? google.answer(call) : { ok: true });
  inALook([]);
  server = await launchRestartableServer({ env: {
    TZ: ZONE_WHERE_IT_IS_10_AM, TAKO_APP_CATALOG_DIR: apps.catalogDir, FAKE_CLAUDE_TOOL_CALLS_FILE: callsFile, FAKE_CLAUDE_DUMP: dump, FAKE_CLAUDE_RELEASE: release, FAKE_CLAUDE_PROMPTS: prompts,
  } });
  const bots = (await api("GET", "/api/bots")).bots;
  const tako = bots.find((bot: any) => bot.defaultBot);
  main = { id: tako.id, threadId: tako.mainThreadId ?? tako.threadId };
  const made = (await api("POST", "/api/bots", { name: "Planner" }, 201)).bot;
  planner = { id: made.id, threadId: made.threadId };
}, 120_000);

afterAll(async () => {
  await server?.close();
  await apps?.close();
  rmSync(scratch, { recursive: true, force: true });
});

it("does nothing until it is switched on", async () => {
  await write(planner, "Plan the week.");
  rmSync(dump, { force: true });
  await api("PATCH", "/api/check-in", { looksPerDay: 1 });
  await restart();
  await new Promise((resolve) => setTimeout(resolve, 2_000));
  expect(await view()).toEqual({ status: { enabled: false, looksPerDay: 1 }, tellMe: NOTHING_SAID, looks: [], weekUsd: 0 });
  expect(existsSync(dump)).toBe(false);
  expect(await api("PATCH", "/api/check-in", { enabled: true, looksPerDay: 3 })).toEqual({ enabled: true, looksPerDay: 3 });
  expect((await api("GET", "/api/config")).checkIn).toEqual({ enabled: true, looksPerDay: 3 });
  await expect.poll(() => saved().startingPointsKnown, { timeout: 10_000 }).toBe(true);
}, 60_000);

it("skips a look without an AI turn when nothing is new", async () => {
  expect(await nextLook()).toMatchObject({ botId: main.id, wokeBy: [], read: [], outcome: { kind: "skipped", why: "nothing-new" }, costUsd: 0 });
  expect(existsSync(dump)).toBe(false);
}, 60_000);

it("pauses itself after two weeks without an answer, says so once, and starts again when switched on", async () => {
  expect((await nextLook((state) => { state.answeredAt = 0; state.sent = [{ at: Date.now() - 15 * DAY, threadId: main.threadId }]; })).outcome).toEqual({ kind: "paused" });
  expect((await view()).status).toMatchObject({ enabled: false, pausedAt: expect.any(Number) });
  const line = "I paused my check-in, because I wrote to you for two weeks and got no answer. Turn it on again whenever you want.";
  await expect.poll(said).toContain(line);
  await restart();
  expect((await view()).looks[0]!.outcome).toEqual({ kind: "paused" });
  expect((await said()).filter((text) => text === line)).toHaveLength(1);

  expect(await api("PATCH", "/api/check-in", { enabled: true })).toEqual({ enabled: true, looksPerDay: 3 });
  await expect.poll(() => saved().startingPointsKnown, { timeout: 10_000 }).toBe(true);
  expect((await nextLook()).outcome).toEqual({ kind: "skipped", why: "nothing-new" });
}, 90_000);

it("with no app connected, a due promise and a line to another bot wake a look, which reads chats and memory and may find nothing to tell", async () => {
  const notes = join(server.dataDir, "workspaces", main.id, "memory");
  mkdirSync(notes, { recursive: true });
  writeFileSync(join(notes, "commitments.md"), "## Open\n- Send Asha the deck · who: Asha is waiting · due 2026-01-05\n");
  await write(planner, "Move the offsite to Friday.");
  inALook([
    { name: "session_search", server: "agents", input: { query: "offsite Friday", bot: "Planner" } },
    { name: "recall_memory", server: "agents", input: { query: "Asha" } },
  ]);
  const before = await threadsOfMain(), look = await nextLook();
  expect(look).toMatchObject({ outcome: { kind: "quiet" }, costUsd: 0.01, refused: [] });
  expect(look.wokeBy).toEqual([
    { kind: "chat", botId: planner.id, name: "Planner", at: expect.any(Number) },
    { kind: "promise", text: "Send Asha the deck", due: "2026-01-05" },
  ]);
  expect(look.read).toEqual([{ kind: "promises" }, { kind: "chat", botId: planner.id, name: "Planner" }, { kind: "memory" }]);
  expect((await api("GET", "/api/to-do")).items).toMatchObject([{ name: "Send Asha the deck", line: "Asha is waiting", waitsFor: "person", due: "2026-01-05" }]);
  expect(existsSync(join(notes, "commitments.md"))).toBe(false);
  expect(await threadsOfMain()).toEqual(before);
  expect(await api("GET", "/api/routines")).toMatchObject({ routines: [], runs: [] });
  expect(Object.keys(JSON.parse(readFileSync(dump, "utf8")).mcpConfig.mcpServers).sort()).toEqual(["agents", "apps", "tako"]);
}, 90_000);

it("app news wakes a look that may only read: every change is refused and listed, and its one message lands in the main bot's chat", async () => {
  for (const id of ["gmail", "slack"]) await api("POST", `/api/connectors/apps/${id}/key`, { values: apps.key }, 201);
  google.mails = [{ id: "m1", threadId: "t1", at: Date.now(), from: "Ada <ada@example.test>", subject: "Q3 numbers", snippet: "By Friday please" }];
  inALook([
    app("gmail", "gmail_search_email", { subject: "Q3" }),
    app("gmail", "gmail_send_email", { receiver: ["ada@example.test"], subject: "Re: Q3", body: "Here" }),
    app("slack", "slack_post_message", { channel: "general", text: "hi" }),
    { name: "send_message", server: "agents", input: { text: "Hello from a look" } },
    tell("Ada needs the Q3 numbers by Friday.", "Ada needs the Q3 numbers", { offers: [{ title: "Reply to Ada", reason: "She asked for Friday", instructions: "Draft the answer to Ada from the sheet" }] }),
    tell("One more thing.", "One more thing"),
  ]);
  apps.calls.length = 0;
  const look = await nextLook();
  expect(look.wokeBy).toEqual([{ kind: "app", app: "gmail", name: "Gmail", from: "Ada <ada@example.test>", at: expect.any(Number) }]);
  expect(look.outcome).toEqual({ kind: "told", about: "Ada needs the Q3 numbers", threadId: main.threadId, messageId: expect.any(String) });
  expect(look.read).toContainEqual({ kind: "app", app: "gmail", name: "Gmail" });
  expect(look.refused).toContainEqual({ app: "Slack", action: "Post Message" });
  expect(apps.calls.map((call) => call.action).filter((action) => action !== "custom_api_call")).toEqual(["gmail_search_email"]);
  const told = (await messages(main.threadId)).find((message) => message.id === (look.outcome as { messageId: string }).messageId);
  expect(told).toMatchObject({ role: "bot", text: "Ada needs the Q3 numbers by Friday." });
  expect((await said()).join("\n")).not.toMatch(/One more thing|Hello from a look|hello from fake claude/);
}, 90_000);

it("writes a second time only after an answer, which pressing Start on an offered job is, and never a third time on one day", async () => {
  inALook([tell("Second.", "Second")]);
  await write(planner, "Book a room.");
  expect(await nextLook()).toMatchObject({ outcome: { kind: "skipped", why: "unanswered" }, costUsd: 0 });
  const chat = await messages(main.threadId), card = chat.find((message) => message.card?.jobOffer), typed = chat.filter((message) => message.role === "user").length;
  expect(card.card.jobOffer.offers).toEqual([{ id: "offer-1", state: "open", title: "Reply to Ada", reason: "She asked for Friday" }]);
  const replies = (await said()).length;
  expect((await api("POST", `/api/threads/${main.threadId}/job-offers/${card.id}/offer-1/start`)).offer.state).toBe("started");
  await expect.poll(async () => (await said()).length, { timeout: 30_000 }).toBeGreaterThan(replies);
  expect(readFileSync(prompts, "utf8")).toContain("Draft the answer to Ada from the sheet");
  expect((await messages(main.threadId)).filter((message) => message.role === "user")).toHaveLength(typed);
  expect((await nextLook()).outcome).toMatchObject({ kind: "told", about: "Second" });
  await write(main, "Thanks again.");
  expect((await nextLook()).outcome).toEqual({ kind: "skipped", why: "limit" });
  expect((await said()).filter((text) => text === "Second.")).toHaveLength(1);
}, 120_000);

it("shows what the person told the bot in chat, and takes changes only it can keep", async () => {
  writeFileSync(callsFile, JSON.stringify([
    { name: "tell_me_about", server: "agents", input: { rule: "never", text: "crypto prices" }, for: "No crypto" },
    { name: "tell_me_about", server: "agents", input: { rule: "quiet", text: "21:30 to 08:00" }, for: "No crypto" },
  ]));
  await write(main, "No crypto please, and nothing between 21:30 and 8.");
  expect((await view()).tellMe).toEqual({ tell: [], never: ["crypto prices"], quiet: { from: "21:30", to: "08:00" } });
  expect(await api("POST", "/api/check-in/tell-me", { rule: "tell", text: "Crypto prices" })).toEqual({ tell: ["Crypto prices"], never: [], quiet: { from: "21:30", to: "08:00" } });
  await api("POST", "/api/check-in/tell-me", { rule: "quiet", text: "08:00 to 08:00" }, 400);
  await api("DELETE", "/api/check-in/tell-me", { rule: "tell" }, 400);
  await api("PATCH", `/api/bots/${main.id}`, { memoryEnabled: false });
  await api("POST", "/api/check-in/tell-me", { rule: "tell", text: "Flight changes" }, 409);
  await api("DELETE", "/api/check-in/tell-me", { rule: "quiet" }, 409);
  await api("PATCH", `/api/bots/${main.id}`, { memoryEnabled: true });
  await api("DELETE", "/api/check-in/tell-me", { rule: "tell", text: "Crypto prices" });
  expect(await api("DELETE", "/api/check-in/tell-me", { rule: "quiet" })).toEqual(NOTHING_SAID);
}, 60_000);

it("holds a look's message back while the person's quiet hours last, and sends it once they are cleared", async () => {
  inALook([tell("Held back.", "Held back"), { name: "Read", input: {}, hold: "idle" }]);
  await write(planner, "Move the room to Monday.");
  await restart((state) => { state.sent = []; });
  await expect.poll(() => saved().running?.message?.about, { timeout: 20_000 }).toBe("Held back");
  await api("POST", "/api/check-in/tell-me", { rule: "quiet", text: "09:00 to 12:30" });
  writeFileSync(release, "");
  const lookThread = saved().running.threadId;
  await expect.poll(async () => (await messages(lookThread)).some((message) => message.turnTerminal), { timeout: 20_000 }).toBe(true);
  await new Promise((resolve) => setTimeout(resolve, 4_500));
  expect(await said()).not.toContain("Held back.");
  await api("DELETE", "/api/check-in/tell-me", { rule: "quiet" });
  await expect.poll(said, { timeout: 10_000 }).toContain("Held back.");
  await expect.poll(async () => (await view()).looks[0]!.outcome, { timeout: 10_000 }).toMatchObject({ kind: "told", about: "Held back" });
  rmSync(release);
}, 90_000);

it("stops a look at once when it is switched off, and starts no other", async () => {
  inALook([tell("Too late.", "Too late"), { name: "Read", input: {}, hold: "idle" }]);
  const before = await threadsOfMain();
  await write(planner, "Cancel the room.");
  await restart((state) => { state.sent = []; });
  await expect.poll(() => saved().running?.message?.about, { timeout: 20_000 }).toBe("Too late");
  expect(await api("PATCH", "/api/check-in", { enabled: false })).toMatchObject({ enabled: false });
  await expect.poll(async () => (await view()).looks[0]!.outcome, { timeout: 10_000 }).toEqual({ kind: "failed", error: "The check-in was turned off while it was looking." });
  expect((await view()).looks[0]!.costUsd).toBeGreaterThan(0);
  expect(await said()).not.toContain("Too late.");
  expect(await threadsOfMain()).toEqual(before);
  const looks = (await view()).looks;
  inALook([]);
  rmSync(dump, { force: true });
  await restart();
  await new Promise((resolve) => setTimeout(resolve, 4_000));
  expect(existsSync(dump)).toBe(false);
  expect((await view()).looks).toEqual(looks);
}, 90_000);

it("ends a look that a restart cut off: nothing of it runs on, its message is not sent, and its line keeps what it read and cost", async () => {
  await api("PATCH", "/api/check-in", { enabled: true });
  await expect.poll(() => saved().startingPointsKnown, { timeout: 10_000 }).toBe(true);
  inALook([{ name: "recall_memory", server: "agents", input: { query: "room" } }, tell("Never sent.", "Never sent"), { name: "Read", input: {}, hold: "idle" }]);
  await write(planner, "Book the big room.");
  const before = await threadsOfMain(), week = (await view()).weekUsd;
  await restart((state) => { state.sent = []; });
  await expect.poll(() => saved().running?.message?.about, { timeout: 20_000 }).toBe("Never sent");
  await new Promise((resolve) => setTimeout(resolve, 1_500));
  rmSync(dump, { force: true });
  await server.stop("SIGKILL");
  await server.start();
  await expect.poll(async () => (await view()).looks[0]!.outcome, { timeout: 20_000 }).toEqual({ kind: "failed", error: "Tako restarted during this check-in." });
  await new Promise((resolve) => setTimeout(resolve, 5_000));
  expect(existsSync(dump)).toBe(false);
  expect(await said()).not.toContain("Never sent.");
  expect(await threadsOfMain()).toEqual(before);
  const { looks, weekUsd } = await view();
  expect(looks[0]!.read).toContainEqual({ kind: "memory" });
  expect(looks[0]!.costUsd).toBeGreaterThan(0);
  expect(weekUsd).toBeCloseTo(week + looks[0]!.costUsd!, 9);

  inALook([]);
  expect((await nextLook()).wokeBy).toContainEqual({ kind: "chat", botId: planner.id, name: "Planner", at: expect.any(Number) });
}, 120_000);
