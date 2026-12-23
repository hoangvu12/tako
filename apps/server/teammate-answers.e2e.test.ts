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
async function plannerWokenFor(...requestIds: string[]): Promise<void> {
  await vi.waitFor(() => {
    const woken = turns(serverA).filter((one) => one.botId === planner.id).map((one) => JSON.stringify(one.prompt));
    const missing = requestIds.filter((id) => !woken.some((prompt) => prompt.includes(` assignment ${id}. Read it with assignment_status`)));
    if (missing.length) throw new Error(`the Planner has not been woken for ${missing.join(", ")}`);
  }, POLL);
  await settled(serverA, planner);
}
async function resultFor(requestId: string): Promise<NonNullable<Row["tool"]>> {
  let found: Row | undefined;
  await vi.waitFor(async () => {
    found = (await rows(serverA, planner.threadId)).find((row) => row.roomRequest?.id === requestId && row.roomRequest.phase === "result");
    if (!found) throw new Error(`no result for ${requestId} on server-a yet`);
  }, POLL);
  return found!.tool!;
}

const queue = async (threadId: string) => (((await api(serverB, "GET", "/api/bots?messages=0")).botQueuedMessages ?? {}) as Record<string, Array<{ queueId: string }>>)[threadId] ?? [];
const queued = async (threadId: string) => (await queue(threadId)).length;
const queuedOnB = (threadId: string) => vi.waitFor(async () => { if (!await queued(threadId)) throw new Error("server-b has not queued the work"); }, POLL);
const started = (threadId: string, text: string) => vi.waitFor(async () => { if (!(await rows(serverB, threadId)).some((row) => row.role === "user" && row.text?.includes(text))) throw new Error(`"${text}" has not started on server-b`); }, POLL);
const botSaid = (threadId: string, text: string) => vi.waitFor(async () => { if (!(await rows(serverB, threadId)).some((row) => row.role === "bot" && row.text === text)) throw new Error(`server-b has not said "${text}"`); }, POLL);
const personSends = async (bot: Bot, threadId: string, text: string) =>
  expect(await api(serverB, "POST", `/api/bots/${bot.id}/messages`, { threadId, text })).toMatchObject({ steered: true });
async function personQueues(bot: Bot, threadId: string, text: string): Promise<void> {
  expect((await api(serverB, "POST", `/api/bots/${bot.id}/messages`, { threadId, text, followUp: "queue" })).status).toBeLessThan(300);
  await queuedOnB(threadId);
}

async function busyThread(name: string, tag: string, reply = `Holding ${tag}.`): Promise<{ filer: Bot; threadId: string }> {
  const filer = await teammate(name);
  script(serverB, filer, { key: `sort-${tag}`, match: [`Sort the files ${tag}.`], reply: `Files sorted ${tag}.` });
  const [first] = await handOver(`hand-sort-${tag}`, { to: filer, message: `Sort the files ${tag}.` });
  await resultFor(first!.requestId);
  await plannerWokenFor(first!.requestId);
  await settled(serverB, filer, first!.threadId);
  script(serverB, filer, { key: `hold-${tag}`, match: [`Hold on ${tag}.`], gateFile: gate(`hold-${tag}`), reply });
  await runControlDusk(["send", "--bot", filer.id, "--task", first!.threadId, "--text", `Hold on ${tag}.`, "--url", serverB.url]);
  await started(first!.threadId, `Hold on ${tag}.`);
  return { filer, threadId: first!.threadId };
}

beforeAll(async () => {
  linked = await launchLinkedServers(["server-a", "server-b"], { scripted: true, wires: true, env: { ...process.env, FAKE_CLAUDE_PLAIN_TEXT: PLAIN } });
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
    await plannerWokenFor(...receipts.map(({ requestId }) => requestId));
  }, 240_000);

  it("busy with the person's message runs a change sent to that thread after it, says it waits, and hands back its own answer", async () => {
    const { filer, threadId } = await busyThread("Filer", "2e2e");
    script(serverB, filer,
      { key: "rename", match: ["Rename the files 2e2f."], gateFile: gate("rename"), reply: "Files renamed 2e2f." },
      { key: "personal", match: ["Something personal 2e2g."], gateFile: gate("personal"), reply: "Unrelated personal answer 2e2g." });
    const [change] = await handOver("hand-rename", { to: filer, message: "Rename the files 2e2f.", thread: threadId });
    expect(change!.detail).toContain("it runs there as Filer after the work still going in that thread");
    await queuedOnB(threadId);
    const [status] = said(await plannerSays("rename-status", [{ tool: "assignment_status", arguments: { id: change!.requestId } }]));
    expect(status).toMatch(new RegExp(`^Assignment ${change!.requestId} → @Filer: queued, not started yet: waits for the work still going in its thread there`));

    writeFileSync(gate("hold-2e2e"), "");
    await started(threadId, "Rename the files 2e2f.");
    await personQueues(filer, threadId, "Something personal 2e2g.");
    writeFileSync(gate("rename"), "");
    await started(threadId, "Something personal 2e2g.");

    expect(await resultFor(change!.requestId)).toMatchObject({ ok: true, output: "Files renamed 2e2f." });
    writeFileSync(gate("personal"), "");
    await settled(serverB, filer, threadId);
    expect(turns(serverB).filter((one) => one.planKey === "rename")).toHaveLength(1);
  }, 180_000);

  it("busy with the person's message keeps a waiting change in line when the person steers their own next message in", async () => {
    const { filer, threadId } = await busyThread("Binder", "4d4d");
    script(serverB, filer, { key: "bind", match: ["Bind the files 4d4e."], reply: "Files bound 4d4e." });
    const [change] = await handOver("hand-bind", { to: filer, message: "Bind the files 4d4e.", thread: threadId });
    await queuedOnB(threadId);
    const [{ queueId: waiting }] = await queue(threadId) as [{ queueId: string }];
    expect((await api(serverB, "POST", `/api/bots/${filer.id}/messages`, { threadId, text: "And mind the dust 4d4f.", followUp: "queue" })).status).toBeLessThan(300);
    const own = (await queue(threadId)).find((one) => one.queueId !== waiting)!;

    expect(await api(serverB, "POST", `/api/bots/${filer.id}/queue/${waiting}/steer`, { threadId })).toMatchObject({ status: 200, queued: true });
    expect((await queue(threadId)).map((one) => one.queueId)).toEqual([waiting, own.queueId]);
    expect(await api(serverB, "POST", `/api/bots/${filer.id}/queue/${own.queueId}/steer`, { threadId })).toMatchObject({ steered: true, queueIds: [own.queueId] });
    expect(await queue(threadId)).toMatchObject([{ queueId: waiting }]);
    writeFileSync(gate("hold-4d4d"), "");

    expect(await resultFor(change!.requestId)).toMatchObject({ ok: true, output: "Files bound 4d4e." });
  }, 180_000);

  it("that sent its result before the person wrote into the same turn hands that result back", async () => {
    const teller = await teammate("Tallier");
    script(serverB, teller, { key: "tally", match: ["Tally the boxes 5t5t."], steps: [{ tool: "send_message", arguments: { text: "12 boxes 5t5t.", end_turn: false } }],
      gateFile: gate("tally"), reply: PLAIN }, { key: "tally-again", match: [RECOVERY], reply: PLAIN });
    const [{ requestId, threadId }] = await handOver("hand-tally", { to: teller, message: "Tally the boxes 5t5t." }) as [Receipt];
    await botSaid(threadId, "12 boxes 5t5t.");
    await personSends(teller, threadId, "Thanks, good to know 5t5u.");
    writeFileSync(gate("tally"), "");

    expect(await resultFor(requestId)).toMatchObject({ ok: true, output: "12 boxes 5t5t." });
  }, 180_000);

  it("whose answer to the hand-over got lost still hands back its result, and only work that never arrived counts as not sent", async () => {
    const [porter, sleeper] = [await teammate("Porter"), await teammate("Sleeper")];
    script(serverB, porter, { key: "carry", match: ["Carry the crates 8c8c."], gateFile: gate("carry"), reply: "Crates carried 8c8c." });
    const lost = { status: 504, error: "server-b did not answer." };
    const wire = linked.wires[1]!;

    let mend = wire.replaceAnswer(({ route }) => route === "teammate-run", lost);
    const [carried] = await handOver("hand-carry", { to: porter, message: "Carry the crates 8c8c." });
    await started(carried!.threadId, "Carry the crates 8c8c.");
    mend();
    writeFileSync(gate("carry"), "");
    expect(await resultFor(carried!.requestId)).toMatchObject({ ok: true, output: "Crates carried 8c8c." });

    mend = wire.answerInstead(({ route }) => route === "teammate-run", lost);
    const [never] = await handOver("hand-never", { to: sleeper, message: "Wake at dawn 8c8d." });
    expect(await resultFor(never!.requestId)).toMatchObject({ ok: false, name: expect.stringContaining("nothing was sent to Sleeper") });
    mend();
  }, 180_000);

  it("whose turn was stopped before it answered says so to the asker", async () => {
    const painter = await teammate("Painter");
    script(serverB, painter, { key: "paint", match: ["Paint the fence 1p1p."], gateFile: gate("paint"), reply: "Fence painted 1p1p." });
    const [{ requestId, threadId }] = await handOver("hand-paint", { to: painter, message: "Paint the fence 1p1p." }) as [Receipt];
    await started(threadId, "Paint the fence 1p1p.");
    expect((await api(serverB, "POST", `/api/bots/${painter.id}/interrupt`, { threadId })).status).toBeLessThan(300);

    expect(await resultFor(requestId)).toMatchObject({ ok: false, name: expect.stringContaining("It was stopped in that thread before it answered.") });
  }, 180_000);

  it("runs waiting work after the asker restarts, even before that device has written its bots to the new Home", async () => {
    expect((await api(serverA, "PUT", "/api/home", { home: serverB.id })).status).toBe(200);
    const { filer, threadId } = await busyThread("Packer", "2h2h");
    script(serverB, filer, { key: "pack", match: ["Pack the files 2h2i."], reply: "Files packed 2h2i." });
    const [change] = await handOver("hand-pack", { to: filer, message: "Pack the files 2h2i.", thread: threadId });
    await queuedOnB(threadId);

    const letWrite = linked.wires[0]!.hold(({ route }) => route === "index-write");
    expect((await api(serverA, "PUT", "/api/home", { home: serverA.id })).status).toBe(200);
    await serverA.stop();
    await serverA.start();
    await sleep(3_000);
    letWrite();
    writeFileSync(gate("hold-2h2h"), "");

    expect(await resultFor(change!.requestId)).toMatchObject({ ok: true, output: "Files packed 2h2i." });
  }, 240_000);

  it("busy when the asker stops the change waiting there drops only that change", async () => {
    const { filer, threadId } = await busyThread("Stacker", "6k6k");
    script(serverB, filer, { key: "restack", match: ["Restack the files 6k6l."], reply: "Files restacked 6k6l." });
    await handOver("hand-restack", { to: filer, message: "Restack the files 6k6l.", thread: threadId });
    await queuedOnB(threadId);

    await plannerSays("stop-restack", [{ tool: "stop_thread", arguments: { all: true } }]);
    await vi.waitFor(async () => { if (await queued(threadId)) throw new Error("the change still waits on server-b"); }, POLL);
    writeFileSync(gate("hold-6k6k"), "");
    await botSaid(threadId, "Holding 6k6k.");
    await settled(serverB, filer, threadId);
    expect(turn(serverB, "restack")).toBeUndefined();
  }, 180_000);

  it("whose person removed the waiting change keeps their running turn when the asker then stops it", async () => {
    const { filer, threadId } = await busyThread("Sorter", "7m7m");
    await handOver("hand-resort", { to: filer, message: "Sort them again 7m7n.", thread: threadId });
    await queuedOnB(threadId);
    const [{ queueId }] = await queue(threadId) as [{ queueId: string }];

    expect((await api(serverB, "DELETE", `/api/bots/${filer.id}/queue/${queueId}`, { threadId })).status).toBe(200);
    await plannerSays("stop-resort", [{ tool: "stop_thread", arguments: { all: true } }]);
    writeFileSync(gate("hold-7m7m"), "");
    await botSaid(threadId, "Holding 7m7m.");
  }, 180_000);

  it("busy with a turn that kept its reply private still sends the person that reply before the waiting change runs", async () => {
    const { filer, threadId } = await busyThread("Teller", "9t9t", PLAIN);
    script(serverB, filer,
      { key: "tell", match: [RECOVERY], reply: "What you asked for 9t9t." },
      { key: "retell", match: ["Tell it again 9t9u."], reply: "Told again 9t9u." });
    const [change] = await handOver("hand-retell", { to: filer, message: "Tell it again 9t9u.", thread: threadId });
    await queuedOnB(threadId);
    writeFileSync(gate("hold-9t9t"), "");

    expect(await resultFor(change!.requestId)).toMatchObject({ ok: true, output: "Told again 9t9u." });
    const said = (await rows(serverB, threadId)).filter((row) => row.role === "bot" && row.kind === "text").map((row) => row.text);
    expect(said.slice(-2)).toEqual(["What you asked for 9t9t.", "Told again 9t9u."]);
  }, 180_000);

  it.each(["server-a", "server-b"])("runs a change that waits there once when %s restarts meanwhile", async (host) => {
    const tag = `8r8r-${host}`;
    const { filer, threadId } = await busyThread(`Labeller ${host}`, tag);
    script(serverB, filer, { key: `relabel-${host}`, match: [`Relabel the files ${tag}.`], reply: `Files relabelled ${tag}.` });
    const [change] = await handOver(`hand-relabel-${host}`, { to: filer, message: `Relabel the files ${tag}.`, thread: threadId });
    await queuedOnB(threadId);

    const restarted = host === "server-a" ? serverA : serverB;
    expect((await api(serverA, "PUT", "/api/home", { home: restarted.id })).status).toBe(200);
    await restarted.stop();
    await restarted.start();
    writeFileSync(gate(`hold-${tag}`), "");

    expect(await resultFor(change!.requestId)).toMatchObject({ ok: true, output: `Files relabelled ${tag}.` });
    expect((await rows(serverB, threadId)).filter((row) => row.role === "user" && row.text?.includes(`Relabel the files ${tag}.`))).toHaveLength(1);
    await botSaid(threadId, `Holding ${tag}.`);
  }, 240_000);

  it("that ends without a reply reads to the asker as a host error, not a provider error", async () => {
    const meter = await teammate("Meter");
    script(serverB, meter,
      { key: "meters", match: ["Read the meters 3m3m."], reply: PLAIN },
      { key: "meters-again", match: [RECOVERY], reply: PLAIN });
    const [{ requestId }] = await handOver("hand-meters", { to: meter, message: "Read the meters 3m3m." }) as [Receipt];
    expect(await resultFor(requestId)).toMatchObject({ ok: false });
    await plannerWokenFor(requestId);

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
