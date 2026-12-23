import { randomBytes } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { afterAll, beforeAll, expect, it } from "vite-plus/test";

import { OWN_ONLY_HEADER } from "./device-bots/serve.ts";
import { launchLinkedServers, type LinkedServer, type LinkedServers } from "./testing/linked-servers.ts";

const POLL = { timeout: 60_000, interval: 250 };
const LONG = "t".repeat(198);
const homeOutsideBefore = process.env.DUSK_VERIFY_HOME_OUTSIDE;
const FILES: Record<string, Buffer> = Object.fromEntries(Object.entries({
  "report:2025": "colon", "_report-2025_": "underscores", "plus+and@at.txt": "plus and at", "with  two spaces .txt": "spaces", "caf\u00e9 \u00fcber.txt": "accents",
  "\u{1f331} seeds.txt": "emoji", [`${"n".repeat(250)}.txt`]: "long", "Case.txt": "upper", "case.txt": "lower", "empty.txt": "", "node_modules/tool/index.js": "module",
  "memory/notes+ideas.md": "- 2026-11-02 \u00b7 Ideas\n", "memory/log/archive@2025.md": "- 2026-11-02 \u00b7 Archive\n", "memory/plants.md": "- 2026-11-02 \u00b7 Basil likes sun\n",
}).map(([path, text]) => [path, Buffer.from(text)]));
FILES["large.bin"] = randomBytes(3_000_000);
const SECRET = ".duskbot-secrets/shop-key";

let linked: LinkedServers;
let home: LinkedServer;
let serverA: LinkedServer;

async function api(server: LinkedServer, method: string, path: string, body?: unknown): Promise<{ status: number; body: any }> {
  const response = await fetch(`${server.url}/api/${path}`, { method, headers: { [OWN_ONLY_HEADER]: "1", "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  return { status: response.status, body: await response.json() };
}
async function ok(...asked: Parameters<typeof api>): Promise<any> {
  const answer = await api(...asked);
  expect(answer.status, `${asked[1]} ${asked[2]}: ${JSON.stringify(answer.body)}`).toBeLessThan(300);
  return answer.body;
}
const mainBot = async (server: LinkedServer) => ((await ok(server, "GET", "bots?messages=0")).bots as any[]).find((bot) => bot.defaultBot);
const moveState = async (server: LinkedServer, id: string) => (await ok(server, "GET", `device-moves/${id}`)).move?.state;
const folderOf = (server: LinkedServer, bot: string, path = "") => join(server.dataDir, "workspaces", bot, path);
function write(server: LinkedServer, bot: string, path: string, text: string | Buffer): void {
  mkdirSync(dirname(folderOf(server, bot, path)), { recursive: true });
  writeFileSync(folderOf(server, bot, path), text);
}
const filesIn = (folder: string): Record<string, Buffer> => Object.fromEntries(readdirSync(folder, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile())
  .map((entry) => join(entry.parentPath, entry.name)).map((path) => [relative(folder, path), readFileSync(path)]));
const memoryOf = async (server: LinkedServer, bot: string) => {
  const { files, library } = await ok(server, "GET", `cloud-send/memory?bot=${bot}`);
  return { files: Object.fromEntries((files as any[]).map((file) => [file.path, file.text])), facts: (library as any[]).map((fact) => fact.text) };
};

beforeAll(async () => {
  process.env.DUSK_VERIFY_HOME_OUTSIDE = "1";
  linked = await launchLinkedServers(["home", "server-a"], { scripted: true, wires: true, env: { DUSK_TEST_MOVE_UNANSWERED_MS: "5000" } });
  [home, serverA] = linked.servers as [LinkedServer, LinkedServer];
}, 120_000);

afterAll(async () => {
  await linked?.close();
  if (homeOutsideBefore === undefined) delete process.env.DUSK_VERIFY_HOME_OUTSIDE;
  else process.env.DUSK_VERIFY_HOME_OUTSIDE = homeOutsideBefore;
}, 60_000);

it.runIf(process.platform === "linux")("moves every file of a bot whatever its name, names the ones with secrets first, and keeps the bot when a file arrives wrong", async () => {
  const { bot } = await ok(serverA, "POST", "bots", { name: "Kestrel" });
  for (const [path, text] of Object.entries(FILES)) write(serverA, bot.id, path, text);
  write(serverA, bot.id, SECRET, "fake-shop-key");
  const chatFile = join("task-workspaces", bot.id, bot.threadId, "draft:1.txt");
  mkdirSync(dirname(join(serverA.dataDir, chatFile)), { recursive: true });
  writeFileSync(join(serverA.dataDir, chatFile), "draft");
  const before = filesIn(folderOf(serverA, bot.id));

  const { staysBehind, confirm } = await ok(serverA, "GET", `device-moves/${bot.id}/plan?deviceId=${home.id}`);
  expect(staysBehind).toEqual([{ kind: "signInFile", names: [SECRET] }]);
  const letThrough = linked.wires[0]!.replaceInput(({ route }) => route === "bot-move-files", ({ sent, ...rest }) => ({ ...rest, ...(sent ? { sent: { ...sent, files: [] } } : {}) }));
  await ok(serverA, "POST", `device-moves/${bot.id}`, { deviceId: home.id, confirm });
  await expect.poll(() => moveState(serverA, bot.id), POLL).toBe("failed");
  letThrough();
  expect(filesIn(folderOf(serverA, bot.id))).toEqual(before);
  await expect.poll(() => existsSync(folderOf(home, bot.id)), POLL).toBe(false);

  await ok(serverA, "POST", `device-moves/${bot.id}`, { deviceId: home.id, confirm });
  await expect.poll(() => moveState(serverA, bot.id), POLL).toBe("moved");
  const there = filesIn(folderOf(home, bot.id));
  for (const path of Object.keys(before)) if (path !== SECRET) expect(there[path]?.equals(before[path]!), path).toBe(true);
  expect(there[SECRET]).toBeUndefined();
  expect(readFileSync(join(home.dataDir, chatFile), "utf8")).toBe("draft");
}, 180_000);

it.runIf(process.platform === "linux")("copies the old main bot's whole folder to Home, and adds its memory to Home's all at once or not at all", async () => {
  const [old, main] = [await mainBot(serverA), await mainBot(home)];
  for (const [path, text] of Object.entries(FILES)) write(serverA, old.id, path, text);
  write(serverA, old.id, SECRET, "fake-shop-key");
  write(serverA, old.id, `memory/${LONG}.md`, "Incoming\n");
  write(home, main.id, `memory/${LONG}.md`, "Local\n");
  write(home, main.id, "memory/plants.md", "- 2026-10-01 \u00b7 Mint spreads\n");
  await ok(serverA, "POST", `bots/${old.id}/library/facts`, { type: "world", fact: "Sam drinks green tea.", meta: { kind: "person", name: "Sam" } });
  write(serverA, old.id, "memory/drafts.md/one.txt", "A folder named like a note");
  write(serverA, old.id, "MEMORY.md", "The gate code is on the fridge.\n");
  const sent = filesIn(folderOf(serverA, old.id));
  const before = await memoryOf(home, main.id);

  await ok(serverA, "PUT", "connectors/gmail/account-choice", { accountId: "ca_work", botId: old.id });
  await ok(serverA, "PATCH", `bots/${old.id}`, { suggestions: false, readsOtherChats: false, limitMode: "ask" });

  const { routine } = await ok(serverA, "POST", "routines", { name: "Morning note", prompt: "Say good morning.", botId: old.id, schedule: { type: "daily", time: "09:00", weekdays: [1] } });
  const blocker = folderOf(home, main.id, "memory/short.md");
  write(serverA, old.id, "memory/short.md", "Only on server-a\n");
  mkdirSync(blocker);
  const { staysBehind, confirm } = await ok(home, "GET", `home/plan?home=${home.id}`);
  expect(staysBehind).toContainEqual({ kind: "signInFile", names: [SECRET] });
  expect(staysBehind).toContainEqual({ kind: "ownSettings", names: [] });
  chmodSync(folderOf(home, main.id, "memory"), 0o500);
  await ok(home, "PUT", "home", { home: home.id, confirm });
  const askedToGoLive = () => linked.wires[0]!.passed.filter(({ route, ended }) => route === "bot-move-live" && ended).length;
  const earlier = askedToGoLive();
  await expect.poll(askedToGoLive, POLL).toBeGreaterThan(earlier + 1);
  expect(await memoryOf(home, main.id)).toEqual(before);
  await ok(home, "PATCH", `routines/${routine.id}`, { name: "Later note" });
  chmodSync(folderOf(home, main.id, "memory"), 0o700);
  await expect.poll(async () => await mainBot(serverA), POLL).toBeUndefined();
  await expect.poll(() => moveState(serverA, old.id), POLL).toBe("moved");

  expect(((await ok(home, "GET", "routines")).routines as any[]).filter((one) => one.id === routine.id)).toMatchObject([{ name: "Later note", botId: main.id, enabled: true }]);
  const copy = filesIn(folderOf(home, main.id, "From server-a/Files"));
  delete sent[SECRET];
  expect(Object.keys(copy).sort()).toEqual([...Object.keys(sent), "memory/short.md"].sort());
  for (const [path, text] of Object.entries(sent)) expect(copy[path]!.equals(text), path).toBe(true);
  expect(JSON.parse(readFileSync(folderOf(home, main.id, "From server-a/Settings.json"), "utf8"))).toMatchObject({ appAccounts: { gmail: "ca_work" }, suggestions: false, readsOtherChats: false, limitMode: "ask" });
  const { files, facts } = await memoryOf(home, main.id);
  expect(files).toEqual({ ...before.files, "MEMORY.md": "The gate code is on the fridge.\n", "memory/plants.md": "- 2026-10-01 \u00b7 Mint spreads\n- 2026-11-02 \u00b7 Basil likes sun\n" });
  expect(facts).toContain("Sam drinks green tea.");
  const { notifications } = await ok(home, "GET", "notifications");
  expect((notifications as any[]).filter((one) => one.botId === main.id && one.body.includes("took over"))).toHaveLength(1);
  const said = ((await ok(home, "GET", `threads/${main.threadId}/messages?limit=100`)).messages as any[]).map((message) => message.tool?.name ?? "").find((name) => name.includes("took over"));
  for (const path of ["memory/notes+ideas.md", "memory/log/archive@2025.md", "memory/short.md", `memory/${LONG}.md`]) expect(said).toContain(path);
  expect(said).not.toContain("memory/plants.md");
}, 180_000);

it("a move that ends leaves the files alone of another bot on its way, whose id starts with the same words", async () => {
  for (const [id, name] of [["research", "Reed"], ["research-two", "Sedge"]]) await ok(serverA, "POST", "bots", { id, name });
  let asked = 0;
  const letFirstGoLive = linked.wires[0]!.hold(({ route }) => route === "bot-move-live" && ++asked === 1);
  try {
    await ok(serverA, "POST", "device-moves/research-two", { deviceId: home.id });
    await expect.poll(() => asked, POLL).toBe(1);
    await ok(serverA, "POST", "device-moves/research", { deviceId: home.id });
    await expect.poll(() => moveState(serverA, "research"), POLL).toBe("moved");
  } finally {
    letFirstGoLive();
  }
  await expect.poll(() => moveState(serverA, "research-two"), POLL).toBe("moved");
  const arrived = ((await ok(home, "GET", "bots?messages=0")).bots as any[]).find((bot) => bot.id === "research-two");
  expect(arrived).toMatchObject({ name: "Sedge" });
  expect(arrived.movedTo).toBeUndefined();
}, 180_000);
