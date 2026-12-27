import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { afterAll, beforeAll, expect, it, vi } from "vite-plus/test";

import { removeTempDir } from "./testing/cleanup.ts";
import { launchLinkedServers, type LinkedServer, type LinkedServers } from "./testing/linked-servers.ts";
import { openSse } from "./testing/sse.ts";

const SHOWS = { timeout: 20_000, interval: 200 };
const FAKE_CLI = join(dirname(fileURLToPath(import.meta.url)), "testing", "fake-claude-cli.ts");

interface Bot { id: string; threadId: string; server: LinkedServer }
interface Fact { id: string; text: string; learnedAt: number }

let linked: LinkedServers;
let scratch: string;
let ada: Bot;
let bo: Bot;

async function api(server: LinkedServer, method: string, path: string, body?: unknown): Promise<any> {
  const response = await fetch(`${server.url}/api/${path}`, { method, headers: { "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const answer = await response.json();
  expect(response.ok, `${method} ${path}: ${JSON.stringify(answer)}`).toBe(true);
  return answer;
}

const onPage = async ({ id, server }: Bot): Promise<Fact[]> => (await api(server, "GET", `bots/${id}/library`)).shared;
const add = ({ id, server }: Bot, fact: string) => api(server, "POST", `bots/${id}/library/facts`, { type: "user_profile", fact });
const forget = async (bot: Bot, text: string) => api(bot.server, "DELETE", `bots/${bot.id}/library/facts/${(await onPage(bot)).find((fact) => fact.text === text)!.id}`);

function saved({ server }: Bot): string[] {
  const db = new DatabaseSync(join(server.dataDir, "messages.db"), { readOnly: true });
  try {
    return (db.prepare("SELECT f.text FROM library_facts f JOIN library_files l ON l.id = f.file_id WHERE l.scope LIKE 'user:%'").all() as unknown as Fact[]).map((fact) => fact.text).sort();
  } finally {
    db.close();
  }
}

const bothKnow = (facts: string[]) => vi.waitFor(async () => {
  for (const bot of [ada, bo]) expect([saved(bot), (await onPage(bot)).map((fact) => fact.text).sort()], bot.server.host).toEqual([facts, facts]);
}, SHOWS);

async function startedWith({ id, threadId, server }: Bot, message: string, update?: Record<string, string>): Promise<string> {
  const dump = join(server.dataDir, "fake-claude-dump.json");
  writeFileSync(join(scratch, "calls.json"), JSON.stringify(update ? [{ server: "agents", name: "memory_update", input: { type: "user_profile", action: "write", ...update } }] : []));
  await api(server, "POST", `bots/${id}/messages`, { text: message, threadId });
  return vi.waitFor(async () => {
    const turn = existsSync(dump) ? JSON.parse(readFileSync(dump, "utf8")) : {};
    expect(JSON.stringify(turn.prompt)).toContain(message);
    expect((await api(server, "GET", "bots?messages=0")).bots.find((one: { id: string }) => one.id === id).busy).toBeFalsy();
    return turn.systemPrompt as string;
  }, SHOWS);
}

beforeAll(async () => {
  scratch = mkdtempSync(join(tmpdir(), "tako-shared-facts-"));
  linked = await launchLinkedServers(["home-a", "laptop-b"], { instances: { claude: {
    driver: "claudeAgent", displayName: "Verification fixture", config: { cli: FAKE_CLI }, environment: { FAKE_CLAUDE_TOOL_CALLS_FILE: join(scratch, "calls.json") },
  } } });
  const [home, laptop] = linked.servers as [LinkedServer, LinkedServer];
  const bot = async (server: LinkedServer, name: string): Promise<Bot> => ({ ...(await api(server, "POST", "bots", { name })).bot, server });
  [ada, bo] = [await bot(home, "Ada"), await bot(laptop, "Bo")];
  for (const [one, fact] of [[ada, "Lives in Lisbon."], [bo, "Works Monday to Thursday."], [ada, "Drinks tea."], [bo, "Drinks tea."]] as const) await add(one, fact);
  await api(home, "PUT", "home", { home: home.id });
}, 120_000);

afterAll(async () => {
  await linked?.close();
  await removeTempDir(scratch);
}, 60_000);

it("two bots on two computers know the same about the person: joined at first, then whatever either page or chat adds, changes or forgets", async () => {
  await bothKnow(["Drinks tea.", "Lives in Lisbon.", "Works Monday to Thursday."]);

  const windowAtHome = await openSse(`${ada.server.url}/api/events`);
  try {
    await add(bo, "Has a sister in Braga.");
    await windowAtHome.until((frame) => frame.kind === "list.changed" && frame.list === "memory" && frame.relayedFrom === undefined, SHOWS.timeout);
  } finally {
    windowAtHome.close();
  }
  const change = async (bot: Bot, from: string, to: string) => {
    const before = (await onPage(bot)).find((fact) => fact.text === from)!;
    await api(bot.server, "PATCH", `bots/${bot.id}/library/facts/${before.id}`, { text: to });
    await vi.waitFor(async () => {
      for (const one of [ada, bo]) expect((await onPage(one)).find((fact) => fact.text === to)?.learnedAt, one.server.host).toBe(before.learnedAt);
    }, SHOWS);
  };
  await change(bo, "Has a sister in Braga.", "Has two sisters in Braga.");
  await change(ada, "Has two sisters in Braga.", "Has a sister in Braga, and one in Faro.");
  await forget(ada, "Drinks tea.");
  await bothKnow(["Has a sister in Braga, and one in Faro.", "Lives in Lisbon.", "Works Monday to Thursday."]);

  await startedWith(bo, "I was born in Evora, remember that.", { fact: "Was born in Evora." });
  await startedWith(ada, "I moved to Porto.", { fact: "Lives in Porto, before that in Lisbon.", replaces: "Lives in Lisbon." });
  const now = ["Has a sister in Braga, and one in Faro.", "Lives in Porto, before that in Lisbon.", "Was born in Evora.", "Works Monday to Thursday."];
  await bothKnow(now);
  for (const bot of [ada, bo]) {
    const start = await startedWith(bot, "Good morning.");
    for (const fact of now) expect(start, bot.server.host).toContain(fact);
    for (const gone of ["Drinks tea.", "Lives in Lisbon."]) expect(start, bot.server.host).not.toContain(gone);
  }
}, 120_000);

it("a bot keeps the facts it last had while Home is off, and a fact forgotten meanwhile stays forgotten on both, also after each restarts", async () => {
  await add(ada, "Keeps bees.");
  await vi.waitFor(() => { expect(saved(bo)).toContain("Keeps bees."); }, SHOWS);
  await ada.server.stop();
  expect(await startedWith(bo, "Is Home off?")).toContain("Keeps bees.");
  await forget(bo, "Keeps bees.");
  await bo.server.stop();
  await bo.server.start();
  expect(saved(ada)).toContain("Keeps bees.");
  await ada.server.start();
  const left = saved(bo);
  expect(left).not.toContain("Keeps bees.");
  await bothKnow(left);

  await bo.server.stop();
  await forget(ada, "Has a sister in Braga, and one in Faro.");
  await ada.server.stop();
  await ada.server.start();
  await bo.server.start();
  await bothKnow(left.filter((fact) => fact !== "Has a sister in Braga, and one in Faro."));
}, 180_000);
