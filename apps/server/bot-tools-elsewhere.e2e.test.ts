import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { afterAll, beforeAll, expect, it, vi } from "vite-plus/test";

import { runControlTako } from "../../scripts/control-tako.ts";
import { launchLinkedServers, type LinkedServer, type LinkedServers } from "./testing/linked-servers.ts";

const POLL = { timeout: 30_000, interval: 250 };

type Bot = { id: string; threadId: string; name: string; defaultBot?: object };
type Step = { tool: string; arguments: Record<string, unknown>; expectError?: boolean };
type Turn = { planKey?: string; evidence: Array<{ step?: unknown; response?: { result?: { content: Array<{ text: string }> } } }> };

let linked: LinkedServers;
let home: LinkedServer;
let laptop: LinkedServer;
let planner: Bot;
let helper: Bot;
let archivist: Bot;
const plans = new Map<LinkedServer, Record<string, { script: unknown[] }>>();

async function api(server: LinkedServer, method: string, path: string, body?: unknown): Promise<any> {
  const res = await fetch(`${server.url}/api/${path}`, { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, ...(await res.json().catch(() => ({})) as object) };
}
const bots = async (server: LinkedServer): Promise<Bot[]> => (await api(server, "GET", "bots?messages=0")).bots;

function script(server: LinkedServer, bot: Bot, words: string, reply: string, steps: Step[] = []): void {
  const plan = plans.get(server) ?? {};
  plans.set(server, plan);
  (plan[bot.id] ??= { script: [] }).script.unshift({ key: words, match: [words], steps, reply });
  writeFileSync(server.planPath, JSON.stringify(plan));
}

async function turnsOn(server: LinkedServer, words: string): Promise<string[]> {
  const evidence = `${server.planPath}.evidence.jsonl`;
  const taken = await vi.waitFor(() => {
    const turn = existsSync(evidence) ? readFileSync(evidence, "utf8").trim().split("\n").filter(Boolean).map((line) => JSON.parse(line) as Turn).find(({ planKey }) => planKey === words) : undefined;
    if (!turn) throw new Error(`no turn "${words}" yet`);
    return turn;
  }, POLL);
  return taken.evidence.flatMap(({ step, response }) => (step && response?.result ? [response.result.content.map(({ text }) => text).join("\n")] : []));
}

async function tell(server: LinkedServer, bot: Bot, words: string, reply: string, steps: Step[] = []): Promise<string[]> {
  script(server, bot, words, reply, steps);
  expect((await api(server, "POST", `bots/${bot.id}/messages`, { text: words })).status).toBeLessThan(300);
  const said = await turnsOn(server, words);
  await runControlTako(["wait", "--bot", bot.id, "--task", bot.threadId, "--timeout", "60", "--url", server.url]);
  return said;
}

beforeAll(async () => {
  linked = await launchLinkedServers(["home-a", "laptop-c"], { scripted: true });
  [home, laptop] = linked.servers as [LinkedServer, LinkedServer];
  expect((await api(home, "PUT", "home", { home: home.id })).status).toBe(200);
  planner = (await api(home, "POST", "bots", { name: "Planner" })).bot;
  archivist = (await api(laptop, "POST", "bots", { name: "Archivist" })).bot;
  await vi.waitFor(async () => {
    const all = await bots(home);
    helper = all.find((bot) => bot.defaultBot)!;
    if (!helper || !all.some(({ id }) => id === archivist.id)) throw new Error("Home does not list every bot yet");
  }, POLL);
}, 180_000);

afterAll(async () => { await linked?.close(); }, 60_000);

it("searches and reads the chats of a bot on another device", async () => {
  await tell(laptop, archivist, "The parcel code is 8842.", "Filed.");
  const [found] = await tell(home, planner, "Look the code up", "Found.", [{ tool: "session_search", arguments: { bot: "Archivist", query: "parcel code" } }]);
  expect(found).toContain("8842");
  const [, threadId, messageId] = /thread (\S+) · message ([^\s\]·]+)/.exec(found!)!;
  const [message, chat] = await tell(home, planner, "Read it in full", "Read.", [
    { tool: "session_search", arguments: { bot: "Archivist", thread_id: threadId, message_id: messageId } },
    { tool: "session_search", arguments: { bot: "Archivist", thread_id: threadId } },
  ]);
  expect(message).toContain("The parcel code is 8842.");
  expect(chat).toContain("Filed.");
}, 120_000);

it("tells the chat when a bot on another device finishes, however short its turn", async () => {
  await tell(home, planner, "Say when the archivist is done", "I will.", [{ tool: "wait_until", arguments: { label: "the archive", kind: "bot_idle", bot: "Archivist" } }]);
  await tell(laptop, archivist, "File this one too", "Filed.");
  await expect.poll(async () => JSON.stringify(await api(home, "GET", `threads/${planner.threadId}/messages?limit=20`)), POLL).toContain("Archivist finished.");
}, 120_000);

it("counts the automations of a bot on another device in the usage it reads", async () => {
  script(laptop, archivist, "Check the shelves.", "All there.");
  const { routine } = await api(laptop, "POST", "routines", { name: "Shelf check", prompt: "Check the shelves.", botId: archivist.id, schedule: { type: "daily", time: "09:00", weekdays: [1], timezone: "UTC" } });
  const { run } = await api(laptop, "POST", `routines/${routine.id}/run`, {});
  await expect.poll(async () => (await api(laptop, "GET", "routines")).runs.find((one: { id: string }) => one.id === run.id)?.status, POLL).toBe("completed");
  const [usage] = await tell(home, helper, "What do my automations use", "This much.", [{ tool: "trigger_info", arguments: { action: "usage" } }]);
  expect(usage).toContain("Shelf check");
}, 120_000);

it("lists and marks read a notification of a bot on another device", async () => {
  await tell(laptop, archivist, "File the last one", "All filed.");
  const there = async () => (await api(laptop, "GET", "notifications")).notifications as Array<{ id: string; botId: string; kind: string; read: boolean }>;
  const { id } = await vi.waitFor(async () => {
    const unread = (await there()).find((entry) => entry.botId === archivist.id && entry.kind === "done" && !entry.read);
    if (!unread) throw new Error("the laptop has not logged the finished turn");
    return unread;
  }, POLL);
  const [listed] = await tell(home, helper, "What is unread", "One.", [{ tool: "list_unread_notifications", arguments: {} }]);
  expect(listed).toContain(id);
  const [marked] = await tell(home, helper, "Mark that one read", "Done.", [{ tool: "mark_notifications_read", arguments: { ids: [id] } }]);
  expect(marked).toContain("Marked 1 read");
  expect((await there()).find((entry) => entry.id === id)?.read).toBe(true);
}, 120_000);

it("starts a thread on another device with the skill, the folder and the task it was given, and says which tool server stayed behind", async () => {
  const text = "---\nname: packing-list\ndescription: Packs a bag the way this person does.\n---\nRoll the shirts first.\n";
  expect((await api(home, "POST", `bots/${planner.id}/skill-template`, { name: "packing-list", description: "Packs a bag the way this person does.", source: "test", text, enabled: true })).status).toBe(201);
  expect((await api(home, "POST", "mcp/servers", { name: "desknotes", command: process.execPath, args: ["--version"] })).status).toBe(201);
  const { project } = await api(home, "POST", `bots/${planner.id}/projects`, { name: "Trips" });
  script(laptop, planner, "PACK-THE-BAG", "Packed.", [{ tool: "read_skill", arguments: { name: "packing-list" } }]);
  script(home, planner, "#Pack finished", "It is packed.");
  const start = { title: "Pack", message: "PACK-THE-BAG", device: "laptop-c" };
  const [, started] = await tell(home, planner, "Pack on the laptop", "On it.", [
    { tool: "create_tracked_tasks", arguments: { tasks: [{ title: "Pack for Lisbon" }] } },
    { tool: "start_thread", arguments: { ...start, skills: ["packing-list"], folder: "Trips", task_id: "PLA-1", mcp_servers: ["desknotes"] } },
  ]);
  const threadId = /thread id: ([\w-]+)/.exec(started!)![1]!;
  expect(started).toContain("Task PLA-1.");
  expect(started).toMatch(/desknotes: not on that thread/);

  expect((await turnsOn(laptop, "PACK-THE-BAG"))[0]).toContain("Roll the shirts first.");
  await expect.poll(async () => (await api(home, "GET", "tracked-tasks")).tasks.find((task: { key: string }) => task.key === "PLA-1"), POLL)
    .toMatchObject({ title: "Pack for Lisbon", status: "review", workerThreadId: threadId });
  const folderOfThread = async () => ((await api(home, "GET", "bots?messages=0")).bots.find((bot: Bot) => bot.id === planner.id).tasks as Array<{ threadId: string; projectId?: string }>)
    .find((task) => task.threadId === threadId)?.projectId;
  await expect.poll(folderOfThread, POLL).toBe(project.id);
  const { project: later } = await api(home, "POST", `bots/${planner.id}/projects`, { name: "Later" });
  expect(await api(home, "PATCH", `bots/${planner.id}/tasks/${threadId}`, { projectId: later.id, title: "Pack light" })).toMatchObject({ status: 200, task: { projectId: later.id, title: "Pack light" } });
  await expect.poll(folderOfThread, POLL).toBe(later.id);

  const [again, noSkill, noFolder, plain] = await tell(home, planner, "Pack it once more", "Asked.", [
    { tool: "start_thread", arguments: { ...start, task_id: "PLA-1" } },
    { tool: "start_thread", arguments: { ...start, skills: ["no-such-skill"] }, expectError: true },
    { tool: "start_thread", arguments: { ...start, folder: "Nowhere" }, expectError: true },
    { tool: "start_thread", arguments: { ...start, plain: true, skills: ["packing-list"] }, expectError: true },
  ]);
  expect(again).toContain(`already has thread #Pack light [thread id: ${threadId}]`);
  expect(noSkill).toContain("no skill named no-such-skill");
  expect(noFolder).toContain('no folder named "Nowhere", the folders are: Trips, Later');
  expect(plain).toContain("leave skills and mcp_servers out");
}, 180_000);
