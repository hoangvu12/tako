import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import { afterAll, beforeAll, describe, expect, it, vi } from "vite-plus/test";

import { runControlDusk } from "../../scripts/control-dusk.ts";
import { launchLinkedServers, type LinkedServer, type LinkedServers } from "./testing/linked-servers.ts";

const POLL = { timeout: 60_000, interval: 250 };
const PLAIN = "Private aside 4w4w.";
const RECOVERY = "written outside send_message";

type Turn = { botId: string; threadId: string; planKey?: string; prompt?: unknown; evidence: Array<{ step?: unknown; response?: { result?: { content: Array<{ text: string }> } } }> };
type Bot = { id: string; threadId: string; name: string };
type Entry = { key: string; match: string[]; repeat?: boolean; steps?: unknown[]; reply?: string; gateFile?: string };
type Row = { role: string; kind: string; text?: string; roomRequest?: { id: string; phase: string }; tool?: { name: string; ok?: boolean; output?: string } };
type Receipt = { requestId: string; threadId: string; detail: string };

let linked: LinkedServers;
let serverA: LinkedServer;
let serverB: LinkedServer;
let planner: Bot;
const plans = new Map<LinkedServer, Record<string, { script: Entry[] }>>();

async function api(server: LinkedServer, method: string, path: string, body?: unknown): Promise<any> {
  const res = await fetch(`${server.url}${path}`, { method, headers: { "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  return { status: res.status, ...(await res.json().catch(() => ({})) as object) };
}
const listed = async (server: LinkedServer, id: string): Promise<(Bot & { deviceOffline?: boolean }) | undefined> => ((await api(server, "GET", "/api/bots?messages=0")).bots as Bot[]).find((one) => one.id === id);
async function newBot(server: LinkedServer, name: string): Promise<Bot> {
  const { id } = (await runControlDusk(["new-bot", "--name", name, "--url", server.url]) as { bot: { id: string } }).bot;
  return (await listed(server, id))!;
}
async function teammate(name: string): Promise<Bot> {
  const bot = await newBot(serverB, name);
  await vi.waitFor(async () => { if ((await listed(serverA, bot.id))?.deviceOffline !== false) throw new Error(`server-a does not list ${name} yet`); }, POLL);
  return bot;
}

function script(server: LinkedServer, bot: Bot, ...entries: Entry[]): void {
  const plan = plans.get(server) ?? {};
  plans.set(server, plan);
  (plan[bot.id] ??= { script: [{ key: `${bot.name}-else`, match: [], repeat: true, reply: "Noted." }] }).script.unshift(...entries);
  writeFileSync(server.planPath, JSON.stringify(plan));
}
const turns = (server: LinkedServer): Turn[] => existsSync(`${server.planPath}.evidence.jsonl`)
  ? readFileSync(`${server.planPath}.evidence.jsonl`, "utf8").trim().split("\n").filter(Boolean).map((line) => JSON.parse(line) as Turn) : [];
const turn = (server: LinkedServer, key: string) => turns(server).find((one) => one.planKey === key);
const gate = (name: string) => `${serverB.planPath}.${name}`;
const rows = async (server: LinkedServer, threadId: string) => (await api(server, "GET", `/api/threads/${threadId}/messages?limit=300`)).messages as Row[];
const said = (one: Turn) => one.evidence.flatMap((entry) => entry.step && entry.response?.result ? [entry.response.result.content.map((part) => part.text).join("\n")] : []);
const settled = (server: LinkedServer, bot: Bot, threadId = bot.threadId) =>
  runControlDusk(["wait", "--bot", bot.id, "--task", threadId, "--for", "turn", "--timeout", "60", "--url", server.url]);

async function plannerSays(key: string, steps: unknown[]): Promise<Turn> {
  await settled(serverA, planner);
  const text = `Planner step ${key} ${Math.random().toString(36).slice(2, 8)}`;
  script(serverA, planner, { key, match: [text], steps, reply: "Done." });
  expect((await api(serverA, "POST", `/api/bots/${planner.id}/messages`, { text })).status).toBeLessThan(300);
  await vi.waitFor(() => { if (!turn(serverA, key)) throw new Error(`the Planner has not taken the ${key} turn`); }, POLL);
  return turn(serverA, key)!;
}
const handOver = async (key: string, ...hands: Array<{ to: Bot; message: string; thread?: string }>): Promise<Receipt[]> =>
  said(await plannerSays(key, hands.map(({ to, message, thread }) => ({ arguments: { bot_ids: [to.id], message, thread: thread ?? "new", title: message } }))))
    .map((text) => (JSON.parse(text) as { receipts: Receipt[] }).receipts[0]!);
async function resultFor(requestId: string): Promise<NonNullable<Row["tool"]>> {
  let found: Row | undefined;
  await vi.waitFor(async () => {
    found = (await rows(serverA, planner.threadId)).find((row) => row.roomRequest?.id === requestId && row.roomRequest.phase === "result");
    if (!found) throw new Error(`no result for ${requestId} on server-a yet`);
  }, POLL);
  return found!.tool!;
}

const queued = async (threadId: string) => (((await api(serverB, "GET", "/api/bots?messages=0")).botQueuedMessages ?? {}) as Record<string, unknown[]>)[threadId]?.length ?? 0;
const queuedOnB = (threadId: string) => vi.waitFor(async () => { if (!await queued(threadId)) throw new Error("server-b has not queued the work"); }, POLL);
async function busyThread(name: string, tag: string): Promise<{ filer: Bot; threadId: string }> {
  const filer = await teammate(name);
  script(serverB, filer, { key: `sort-${tag}`, match: [`Sort the files ${tag}.`], reply: `Files sorted ${tag}.` });
  const [first] = await handOver(`hand-sort-${tag}`, { to: filer, message: `Sort the files ${tag}.` });
  await resultFor(first!.requestId);
  await settled(serverB, filer, first!.threadId);
  script(serverB, filer, { key: `hold-${tag}`, match: [`Hold on ${tag}.`], gateFile: gate(`hold-${tag}`), reply: `Holding ${tag}.` });
  await runControlDusk(["send", "--bot", filer.id, "--task", first!.threadId, "--text", `Hold on ${tag}.`, "--url", serverB.url]);
  await vi.waitFor(async () => { if (!(await rows(serverB, first!.threadId)).some((row) => row.role === "user" && row.text === `Hold on ${tag}.`)) throw new Error("the person's message has not started on server-b"); }, POLL);
  return { filer, threadId: first!.threadId };
}

beforeAll(async () => {
  linked = await launchLinkedServers(["server-a", "server-b"], { scripted: true, env: { ...process.env, FAKE_CLAUDE_PLAIN_TEXT: PLAIN } });
  [serverA, serverB] = linked.servers as [LinkedServer, LinkedServer];
  expect((await api(serverA, "PUT", "/api/home", { home: serverA.id })).status).toBe(200);
  planner = await newBot(serverA, "Planner");
}, 180_000);

afterAll(async () => {
  await linked?.close();
}, 60_000);

describe("a teammate on another Device", () => {
  it("whose reply first stayed private hands back the answer it then sends, whenever the asker polls", async () => {
    const ledgers = await Promise.all(["Abacus", "Bramble", "Cinder", "Dune", "Ember"].map((name) => teammate(name)));
    ledgers.forEach((bot, index) => script(serverB, bot,
      { key: `count-${index}`, match: [`Count ledger ${index} 7q7q.`], gateFile: gate(`ledger-${index}`), reply: PLAIN },
      { key: `count-${index}-sent`, match: [RECOVERY], reply: `Ledger ${index} totals 7q7q.` }));
    const receipts = await handOver("hand-ledgers", ...ledgers.map((to, index) => ({ to, message: `Count ledger ${index} 7q7q.` })));
    await vi.waitFor(async () => {
      for (const { threadId } of receipts) if (!(await rows(serverB, threadId)).some((row) => row.role === "user")) throw new Error("not every ledger started on server-b");
    }, POLL);

    for (const index of ledgers.keys()) {
      writeFileSync(gate(`ledger-${index}`), "");
      await sleep(200);
    }

    for (const [index, { requestId }] of receipts.entries()) {
      expect(await resultFor(requestId)).toMatchObject({ ok: true, output: `Ledger ${index} totals 7q7q.` });
    }
  }, 240_000);

  it("busy in the thread it is sent to runs the work after what is going there, as the receipt says", async () => {
    const { filer, threadId } = await busyThread("Filer", "2e2e");
    script(serverB, filer, { key: "rename", match: ["Rename the files 2e2f."], reply: "Files renamed 2e2f." });
    const [retry] = await handOver("hand-rename", { to: filer, message: "Rename the files 2e2f.", thread: threadId });
    expect(retry!.detail).toContain("after the work still going in that thread");
    await queuedOnB(threadId);

    writeFileSync(gate("hold-2e2e"), "");
    expect(await resultFor(retry!.requestId)).toMatchObject({ ok: true, output: "Files renamed 2e2f." });
  }, 180_000);

  it("busy when the asker stops the work it queued there drops only that work and lets its running turn finish", async () => {
    const { filer, threadId } = await busyThread("Stacker", "6k6k");
    script(serverB, filer, { key: "restack", match: ["Restack the files 6k6l."], reply: "Files restacked 6k6l." });
    await handOver("hand-restack", { to: filer, message: "Restack the files 6k6l.", thread: threadId });
    await queuedOnB(threadId);

    await plannerSays("stop-restack", [{ tool: "stop_thread", arguments: { all: true } }]);
    await vi.waitFor(async () => { if (await queued(threadId)) throw new Error("the retry is still queued on server-b"); }, POLL);
    writeFileSync(gate("hold-6k6k"), "");
    await vi.waitFor(async () => { if (!(await rows(serverB, threadId)).some((row) => row.role === "bot" && row.text === "Holding 6k6k.")) throw new Error("the running turn has not finished"); }, POLL);
    await settled(serverB, filer, threadId);
    await sleep(2_000);
    expect(turn(serverB, "restack")).toBeUndefined();
  }, 180_000);

  it("that ends without a reply reads to the asker as a host error, not a provider error", async () => {
    const meter = await teammate("Meter");
    script(serverB, meter,
      { key: "meters", match: ["Read the meters 3m3m."], reply: PLAIN },
      { key: "meters-again", match: [RECOVERY], reply: PLAIN });
    const [{ requestId }] = await handOver("hand-meters", { to: meter, message: "Read the meters 3m3m." }) as [Receipt];
    expect(await resultFor(requestId)).toMatchObject({ ok: false });

    const [status] = said(await plannerSays("meters-status", [{ tool: "assignment_status", arguments: { id: requestId } }]));
    expect(status!.split("\n")[0]).toMatch(new RegExp(`^Assignment ${requestId} → @Meter: failed \\(host_error\\)`));
  }, 180_000);

  it("whose result wakes the asker keeps the asker's private text out of the person's chat", async () => {
    const stocker = await teammate("Stocker");
    script(serverB, stocker, { key: "stock", match: ["Count the stock 5s5s."], gateFile: gate("stock"), reply: "Stock counted 5s5s." });
    const [{ requestId }] = await handOver("hand-stock", { to: stocker, message: "Count the stock 5s5s." }) as [Receipt];
    script(serverA, planner,
      { key: "stock-woken", match: [`assignment ${requestId}. Read it with assignment_status`], reply: PLAIN },
      { key: "stock-sent", match: [RECOVERY], reply: "The stock is counted 5s5s." });
    writeFileSync(gate("stock"), "");

    await vi.waitFor(() => { if (!turn(serverA, "stock-sent")) throw new Error("the Planner has not sent what it owed"); }, POLL);
    await settled(serverA, planner);
    const texts = (await rows(serverA, planner.threadId)).filter((row) => row.role === "bot" && row.kind === "text").map((row) => row.text);
    expect(texts).toContain("The stock is counted 5s5s.");
    expect(texts).not.toContain(PLAIN);
  }, 180_000);
});
