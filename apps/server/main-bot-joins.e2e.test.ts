import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vite-plus/test";

import { OWN_ONLY_HEADER } from "./device-bots/serve.ts";
import { skillMd } from "./testing/app-skills.ts";
import { launchLinkedServers, type LinkedServer, type LinkedServers } from "./testing/linked-servers.ts";
import { appendUsage } from "./usage-ledger.ts";

const OWN_ONLY = { [OWN_ONLY_HEADER]: "1" };
const POLL = { timeout: 60_000, interval: 250 };
const homeOutsideBefore = process.env.TAKO_VERIFY_HOME_OUTSIDE;

let linked: LinkedServers;
let home: LinkedServer;
let serverA: LinkedServer;
let laptopC: LinkedServer;
let old: { id: string; threadId: string };
let main: { id: string; threadId: string };

async function ok(server: LinkedServer, method: string, path: string, body?: unknown): Promise<any> {
  const response = await fetch(`${server.url}${path}`, { method, headers: { ...OWN_ONLY, "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const text = await response.text();
  expect(response.status, `${method} ${path}: ${text}`).toBeLessThan(300);
  return text ? JSON.parse(text) : null;
}
const mainBots = async (server: LinkedServer) => ((await ok(server, "GET", "/api/bots?messages=0")).bots as any[]).filter((bot) => bot.defaultBot);
const routines = async (server: LinkedServer) => Object.fromEntries(((await ok(server, "GET", "/api/routines")).routines as any[]).filter((one) => one.name.startsWith("Seeds")).map((one) => [one.name, { bot: one.botId, on: one.enabled }]));
const waits = async (server: LinkedServer) => ((await ok(server, "GET", "/api/waits")).waits as any[]).map((wait) => `${wait.label} ${wait.botId}`);
const memory = async (server: LinkedServer, bot: string) => {
  const { files, library } = await ok(server, "GET", `/api/cloud-send/memory?bot=${bot}`);
  return { files: Object.fromEntries((files as any[]).map((file) => [file.path, file.text])), facts: (library as any[]).map((fact) => fact.text) };
};
const inFolder = (server: LinkedServer, bot: string, path: string) => join(server.dataDir, "workspaces", bot, path);
const write = (server: LinkedServer, bot: string, path: string, text: string) => {
  mkdirSync(dirname(inFolder(server, bot, path)), { recursive: true });
  writeFileSync(inFolder(server, bot, path), text);
};
const chat = async (server: LinkedServer, threadId: string) => ((await ok(server, "GET", `/api/threads/${threadId}/messages?limit=100`)).messages as any[]);
const told = async () => ((await ok(home, "GET", "/api/notifications")).notifications as any[]).filter((one) => one.botId === main.id && one.body.includes("took over")).map((one) => one.body as string);
const moveState = async () => (await ok(serverA, "GET", `/api/device-moves/${old.id}`)).move?.state;

beforeAll(async () => {
  process.env.TAKO_VERIFY_HOME_OUTSIDE = "1";
  linked = await launchLinkedServers(["home", "server-a", "laptop-c"], { scripted: true, wires: true, env: { TAKO_TEST_MOVE_UNANSWERED_MS: "5000" } });
  [home, serverA, laptopC] = linked.servers as [LinkedServer, LinkedServer, LinkedServer];
  [[main], [old]] = await Promise.all([mainBots(home), mainBots(serverA)]) as [[typeof main], [typeof old]];
}, 120_000);

afterAll(async () => {
  await linked?.close();
  if (homeOutsideBefore === undefined) delete process.env.TAKO_VERIFY_HOME_OUTSIDE;
  else process.env.TAKO_VERIFY_HOME_OUTSIDE = homeOutsideBefore;
}, 60_000);

const GARDEN_RULES = {
  id: "d_0123456789ab", title: "Garden rules", kind: "markdown", words: 3, bytes: 14, createdAt: 1, updatedAt: 2, version: 2, by: "person", manual: true, content: "Water at dawn.",
  history: [{ version: 1, at: 1, by: "bot", content: "Water at noon." }],
};

const seedsOn = async (server: LinkedServer) => ((await ok(server, "GET", "/api/routines")).routines as any[]).find((one) => one.name === "Seeds on");

it("hands an old main bot's routines, waits and memory to the main bot on Home once, and keeps the old bot as it was until Home has all of it", async () => {
  const schedule = { type: "daily", time: "09:00", weekdays: [1] };
  await ok(serverA, "POST", "/api/routines", { name: "Seeds on", prompt: `Read ${inFolder(serverA, old.id, "plans/beds.txt")}`, botId: old.id, schedule });
  await ok(serverA, "POST", "/api/routines", { name: "Seeds off", prompt: "Rest.", botId: old.id, schedule, enabled: false });
  const { id: seeds } = await seedsOn(serverA);
  await ok(serverA, "PUT", "/api/usage/caps", { kind: "routine", id: seeds, usd: 0.02 });
  const { id: gardenRules } = GARDEN_RULES;
  await serverA.stop();
  const rulesFile = join(serverA.dataDir, "bot-documents", old.id, `${gardenRules}.json`);
  mkdirSync(dirname(rulesFile), { recursive: true });
  writeFileSync(rulesFile, JSON.stringify({ ...GARDEN_RULES, botId: old.id }));
  await appendUsage(serverA.dataDir, { botId: old.id, botName: "Old main bot", threadId: old.threadId, instanceId: "claude", driverKind: "claude", model: "m", input: 1, output: 1, costUsd: 0.02, trigger: { kind: "routine", routineId: seeds, runId: "earlier" } });
  await serverA.start();
  await ok(serverA, "POST", "/api/webhooks", { name: "Garden sensor", prompt: "Read it.", botId: old.id });
  await ok(serverA, "PATCH", `/api/bots/${old.id}`, { soul: "Always talk about tomatoes." });
  await ok(serverA, "POST", `/api/bots/${old.id}/library/facts`, { type: "world", fact: "Sam drinks green tea.", meta: { kind: "person", name: "Sam" } });
  await ok(serverA, "POST", `/api/bots/${old.id}/skill-template`, { text: skillMd("prune") });
  await ok(home, "POST", `/api/bots/${main.id}/skill-template`, { text: skillMd("bins") });
  const compost = { ours: skillMd("compost", "Turn it weekly."), theirs: skillMd("compost", "Keep it wet."), now: skillMd("compost", "Turn it weekly and keep it wet.") };
  for (const [server, bot, first] of [[serverA, old.id, compost.theirs], [home, main.id, compost.ours]] as const) {
    await ok(server, "POST", `/api/bots/${bot}/skill-template`, { text: first });
    await ok(server, "PUT", `/api/bots/${bot}/skills/compost/file`, { file: "SKILL.md", text: compost.now });
  }
  write(serverA, old.id, "plans/beds.txt", "Bed one: basil");
  write(serverA, old.id, "empty.txt", "");
  write(serverA, old.id, "MEMORY.md", "# Garden\n\nThe gate code is on the fridge.\n");
  write(serverA, old.id, "memory/plants.md", "- 2026-11-02 · Basil likes sun\n");
  write(home, main.id, "MEMORY.md", "# House\n\nBins go out on Monday.\n");
  write(home, main.id, "memory/plants.md", "- 2026-10-01 · Mint spreads\n");
  const lunch = Date.now() + 60_000;
  writeFileSync(serverA.planPath, JSON.stringify({ [old.id]: { script: [{ key: "wait", match: ["Wait for lunch"], reply: "Done.", steps: [
    { tool: "wait_until", arguments: { label: "lunch", kind: "time", at: new Date(lunch).toISOString() } },
    { tool: "wait_until", arguments: { label: "the export", kind: "file_exists", path: join(serverA.dataDir, "never.csv") } },
  ] }] } }));
  await ok(serverA, "POST", `/api/bots/${old.id}/messages`, { text: "Wait for lunch" });
  await expect.poll(async () => (await waits(serverA)).length, POLL).toBe(2);
  await expect.poll(async () => (await mainBots(serverA))[0].busy, POLL).toBe(false);

  const { staysBehind, moves, confirm } = await ok(home, "GET", `/api/home/plan?home=${home.id}`);
  expect(moves).toBeNull();
  expect(staysBehind).toEqual([{ kind: "webhook", names: ["Garden sensor"] }, { kind: "wait", names: ["the export"] }, { kind: "instructions", names: [] }]);
  const before = { routines: await routines(serverA), waits: await waits(serverA), memory: await memory(serverA, old.id) };
  expect(before.routines).toEqual({ "Seeds on": { bot: old.id, on: true }, "Seeds off": { bot: old.id, on: false } });

  const letThrough = linked.wires[0]!.answerInstead(({ route }) => route === "bot-move-part", { status: 503, error: "Gone." });
  const refused = await fetch(`${home.url}/api/home`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ home: home.id }) });
  expect({ status: refused.status, body: await refused.json() }).toMatchObject({ status: 409, body: { staysBehind, moves: null, confirm } });
  expect((await ok(home, "GET", "/api/home")).home).toBeNull();
  await ok(home, "PUT", "/api/home", { home: home.id, confirm });
  await expect.poll(moveState, POLL).toBe("failed");
  expect({ routines: await routines(serverA), waits: await waits(serverA), memory: await memory(serverA, old.id) }).toEqual(before);
  expect((await mainBots(serverA))[0]).toMatchObject({ id: old.id });
  expect((await mainBots(serverA))[0].movedTo).toBeUndefined();
  expect(((await ok(serverA, "GET", "/api/webhooks")).webhooks as any[]).map((hook) => hook.enabled)).toEqual([true]);
  expect(await routines(home)).toEqual({});

  const homeBefore = await memory(home, main.id);
  letThrough();
  const answerArrives = linked.wires[0]!.replaceAnswer(({ route }) => route === "bot-move-join", { status: 504, error: "Too slow." });
  await home.stop();
  await home.start();
  const asked = (route: string) => linked.wires[0]!.passed.filter((one) => one.route === route && one.from === serverA.address && one.ended).length;
  await expect.poll(() => asked("bot-move-join"), POLL).toBeGreaterThan(0);
  expect({ routines: await routines(home), waits: await waits(home), memory: await memory(home, main.id), folder: existsSync(inFolder(home, main.id, "From server-a")) }).toEqual({ routines: {}, waits: [], memory: homeBefore, folder: false });
  expect((await mainBots(serverA)).map((bot) => bot.id)).toEqual([old.id]);
  await expect.poll(moveState, POLL).toBe("failed");
  expect({ routines: await routines(serverA), waits: await waits(serverA), memory: await memory(serverA, old.id) }).toEqual(before);
  expect(await memory(home, main.id)).toEqual(homeBefore);
  answerArrives();
  const goesLive = linked.wires[0]!.answerInstead(({ route }) => route === "bot-move-live", { status: 503, error: "Gone." });
  await home.stop();
  await home.start();
  await expect.poll(() => mainBots(serverA), POLL).toEqual([]);
  await expect.poll(() => asked("bot-move-live"), POLL).toBeGreaterThan(0);
  expect(await routines(home)).toEqual({});
  await home.stop();
  await home.start();
  goesLive();
  for (const server of [serverA, laptopC]) await expect.poll(() => mainBots(server), POLL).toEqual([]);
  await expect.poll(() => routines(home), POLL).toEqual({ "Seeds on": { bot: main.id, on: true }, "Seeds off": { bot: main.id, on: false } });

  expect(Date.now()).toBeLessThan(lunch);
  expect(await routines(serverA)).toEqual({});
  const { skills } = await ok(home, "GET", `/api/bots/${main.id}/skills`);
  expect((skills as any[]).filter((skill) => skill.enabled).map((skill) => skill.name)).toEqual(["bins", "compost", "prune"]);
  const compostOnHome = (path = "") => `/api/bots/${main.id}/skills/compost${path}`;
  const { changes } = await ok(home, "GET", compostOnHome("/changes"));
  expect((changes as any[]).map((change) => [change.canRollBack, change.files[0].before])).toEqual([[true, compost.ours], [true, compost.theirs]]);
  await ok(home, "POST", compostOnHome("/roll-back"), { change: changes[1].id });
  expect((await ok(home, "GET", compostOnHome())).text).toBe(compost.theirs);
  const folder = "From server-a";
  const prompt = ((await ok(home, "GET", "/api/routines")).routines as any[]).find((one) => one.name === "Seeds on").prompt;
  expect(prompt).toBe(`Read ${inFolder(home, main.id, `${folder}/Files/plans/beds.txt`)}`);
  expect(readFileSync(inFolder(home, main.id, `${folder}/Files/plans/beds.txt`), "utf8")).toBe("Bed one: basil");
  expect(readFileSync(inFolder(home, main.id, `${folder}/Files/empty.txt`), "utf8")).toBe("");
  expect(readFileSync(inFolder(home, main.id, `${folder}/Instructions.md`), "utf8")).toBe("Always talk about tomatoes.");
  expect(existsSync(inFolder(home, main.id, `${folder} 2`))).toBe(false);
  expect(await memory(home, main.id)).toEqual({
    files: {
      "MEMORY.md": "# House\n\nBins go out on Monday.\n",
      "memory/From server-a MEMORY.md": "# Garden\n\nThe gate code is on the fridge.\n",
      "memory/plants.md": "- 2026-10-01 · Mint spreads\n- 2026-11-02 · Basil likes sun\n",
    },
    facts: expect.arrayContaining(["Sam drinks green tea."]),
  });
  expect(await ok(home, "GET", `/api/bots/${main.id}/documents/${gardenRules}`)).toMatchObject({ botId: main.id, title: "Garden rules", content: "Water at dawn.", by: "person", manual: true, versions: [{ version: 1, by: "bot" }] });
  await expect.poll(moveState, POLL).toBe("moved");
  const [aside] = readdirSync(join(serverA.dataDir, "set-aside-bots")).map((name) => join(serverA.dataDir, "set-aside-bots", name));
  await expect.poll(() => existsSync(join(aside!, "not-needed-since.json")), POLL).toBe(true);
  expect(await told()).toEqual([expect.stringContaining("Webhooks (Garden sensor)")]);

  await ok(home, "PATCH", `/api/routines/${seeds}`, { schedule: { type: "once", at: Date.now() + 2_000 } });
  const seedsRun = async () => ((await ok(home, "GET", "/api/routines")).runs as any[]).find((run) => run.routineId === seeds && run.finishedAt);
  await expect.poll(seedsRun, POLL).toMatchObject({ status: "missed", error: "Not started: this routine reached its weekly cap" });
  expect(((await ok(home, "GET", "/api/usage/battery")).rows as any[]).filter((row) => row.id === seeds)).toEqual([]);

  const saidLunch = async () => (await chat(home, main.threadId)).filter((message) => message.wait?.status === "fired").length;
  await expect.poll(saidLunch, { ...POLL, timeout: 130_000 }).toBe(1);
  expect(await waits(home)).toEqual([]);
}, 270_000);
