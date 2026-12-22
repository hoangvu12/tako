import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vite-plus/test";

import { SessionRegistry } from "./sessions.ts";
import { launchLinkedServers, type LinkedServer, type LinkedServers } from "./testing/linked-servers.ts";
import { agentsEnv } from "./testing/mounted-mcp.ts";

const POLL = { timeout: 20_000, interval: 250 };
interface Bot { id: string; threadId: string; name: string }

let linked: LinkedServers;
let home: LinkedServer;
let laptop: LinkedServer;
let writer: Bot;
let scout: Bot;
let gates: string;
let gate: string;
const tokens: Record<string, string> = {};

async function api(server: LinkedServer, method: string, path: string, body?: unknown, token?: string): Promise<any> {
  const res = await fetch(`${server.url}/api/${path}`, { method, headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, ...(await res.json().catch(() => ({})) as object) };
}
const on = (server: LinkedServer, path: string) => `${path}${path.includes("?") ? "&" : "?"}onDevice=${server.id}`;
const once = (bot: Bot, name: string) => ({ name, prompt: "Hi", botId: bot.id, schedule: { type: "once", at: Date.now() + 3_600_000 } });
const ids = (rows: Array<{ id: string }>) => rows.map((row) => row.id);

beforeAll(async () => {
  gates = mkdtempSync(join(tmpdir(), "dusk-who-reaches-"));
  gate = join(gates, "finish");
  writeFileSync(gate, "");
  linked = await launchLinkedServers(["home-a", "laptop-c"], { env: { FAKE_CLAUDE_MODE: "slow", FAKE_CLAUDE_SLOW_FINISH_GATE: gate } });
  [home, laptop] = linked.servers as [LinkedServer, LinkedServer];
  await api(home, "PUT", "home", { home: home.id });
  writer = (await api(home, "POST", "bots", { name: "Writer" })).bot;
  scout = (await api(laptop, "POST", "bots", { name: "Scout" })).bot;
  await home.stop();
  const sessions = new SessionRegistry({ file: join(home.dataDir, "sessions.json") });
  const invited = sessions.openPairing({ scopes: ["client"], member: { email: "mate@example.test", role: "member" } });
  const joined = sessions.exchange({ code: invited.code, label: "A member's laptop", source: "127.0.0.1" });
  if (!joined.ok) throw new Error(joined.error);
  tokens.member = joined.token;
  tokens.guest = sessions.issue({ label: "A guest's browser", scopes: ["client"] }).token;
  tokens.phone = sessions.issue({ label: "The owner's phone", scopes: ["admin", "client"] }).token;
  sessions.close();
  await home.start();
  await vi.waitFor(async () => { if (!ids((await api(home, "GET", "bots?messages=0")).bots).includes(scout.id)) throw new Error("Home does not list the laptop's bot yet"); }, POLL);
}, 120_000);

afterAll(async () => {
  await linked?.close();
  rmSync(gates, { recursive: true, force: true });
}, 60_000);

describe("another device's bot", () => {
  it.each(["member", "guest"])("is out of reach for a %s signed in here, named or asked for by device", async (who) => {
    const { routine } = await api(laptop, "POST", "routines", once(scout, "Scout's own"));
    for (const place of [(path: string) => path, (path: string) => on(laptop, path)]) {
      const attempts: Array<[string, string, unknown?]> = [
        ["GET", `threads/${scout.threadId}/messages`],
        ["POST", `bots/${scout.id}/messages`, { text: "Let me in", threadId: scout.threadId }],
        ["PATCH", `bots/${scout.id}`, { name: "Taken over" }],
        ["POST", "routines", once(scout, "Smuggled")],
        ["PATCH", `routines/${routine.id}`, { name: "Smuggled" }],
        ["DELETE", `routines/${routine.id}`],
        ["PUT", "usage/caps", { kind: "bot", id: scout.id, usd: 1 }],
        ["POST", "teams/export", { botIds: [scout.id] }],
        ["DELETE", `storage/bot-files/${scout.id}/${scout.threadId}`],
      ];
      for (const [method, path, body] of attempts) expect((await api(home, method, place(path), body, tokens[who])).status, `${method} ${place(path)}`).toBeGreaterThan(401);
      for (const path of ["bots?messages=0", "routines", "search?q=Scout", "storage/bot-files", "usage"]) expect(JSON.stringify(await api(home, "GET", place(path), undefined, tokens[who])), place(path)).not.toContain(scout.id);
    }
    const { bots } = await api(laptop, "GET", on(laptop, "bots?messages=0"));
    expect(bots.find((bot: Bot) => bot.id === scout.id).name).toBe("Scout");
    expect((await api(laptop, "GET", on(laptop, "routines"))).routines.map((one: { name: string }) => one.name)).toEqual(["Scout's own"]);
    await api(laptop, "DELETE", `routines/${routine.id}`);
  }, 60_000);

  it("answers the owner's own phone as it answers the owner here", async () => {
    const made = await api(home, "POST", "routines", once(scout, "From the phone"), tokens.phone);
    expect(made).toMatchObject({ status: 201, routine: { botId: scout.id } });
    expect(ids((await api(home, "GET", "routines", undefined, tokens.phone)).routines)).toContain(made.routine.id);
    expect((await api(home, "DELETE", `routines/${made.routine.id}`, undefined, tokens.phone)).status).toBe(200);
  });

  it("does not take a bot's own token from here, wherever the request is sent", async () => {
    const dump = join(home.dataDir, "fake-claude-dump.json");
    rmSync(dump, { force: true });
    rmSync(gate, { force: true });
    try {
      await api(home, "POST", `bots/${writer.id}/messages`, { text: "Work on it", threadId: writer.threadId });
      const token = await vi.waitFor(() => agentsEnv(JSON.parse(readFileSync(dump, "utf8")).mcpConfig.mcpServers.agents).DUSK_COMMS_TOKEN!, POLL);
      const wait = { label: "the report", kind: "file_exists", path: join(gates, "never"), follow_up: "Say so." };
      expect((await api(home, "POST", "internal/waits", wait, token)).status).toBe(201);
      expect((await api(home, "POST", on(laptop, "internal/waits"), wait, token)).status).toBe(401);
      expect((await api(laptop, "POST", "internal/waits", wait, token)).status).toBe(401);
      expect((await api(laptop, "GET", on(laptop, "waits"))).waits).toEqual([]);
    } finally {
      writeFileSync(gate, "");
    }
  }, 60_000);
});

it("forgets a device's routines and queued messages when it is unlinked, and sends it nothing more", async () => {
  await api(laptop, "PATCH", "config", { threads: { maxConcurrentPerBot: 1 } });
  const { routine } = await api(home, "POST", "routines", once(scout, "Gone with it"));
  const [busy, waiting] = [(await api(laptop, "POST", `bots/${scout.id}/tasks`, { title: "Busy" })).task, (await api(laptop, "POST", `bots/${scout.id}/tasks`, { title: "Waiting" })).task];
  await api(laptop, "PATCH", `bots/${scout.id}`, { mainThreadChoice: scout.threadId });
  rmSync(gate, { force: true });
  await api(home, "POST", `bots/${scout.id}/messages`, { text: "First", threadId: busy.threadId });
  await api(home, "POST", `bots/${scout.id}/messages`, { text: "Next", threadId: waiting.threadId });
  await expect.poll(async () => Object.keys((await api(home, "GET", "bots?messages=0")).botQueuedMessages), POLL).toEqual([waiting.threadId]);
  await api(home, "GET", "routines");

  await laptop.unlink();

  await expect.poll(async () => (await api(home, "GET", "bots?messages=0")).botQueuedMessages, POLL).toEqual({});
  const lists = await api(home, "GET", "routines");
  expect(ids(lists.routines)).not.toContain(routine.id);
  expect(await api(home, "PATCH", `routines/${routine.id}`, { enabled: false })).toMatchObject({ status: 404 });
  expect((await api(home, "POST", `bots/${scout.id}/messages`, { text: "Still there?", threadId: scout.threadId })).status).toBeGreaterThanOrEqual(400);
  expect((await api(home, "GET", on(laptop, "routines"))).status).toBeGreaterThanOrEqual(400);
  expect((await api(laptop, "GET", on(laptop, "routines"))).routines).toEqual([expect.objectContaining({ id: routine.id, enabled: true })]);
}, 90_000);

it("gives a device with no other one its own usage answers, unchanged", async () => {
  const alone = await launchLinkedServers(["desk-d"]);
  try {
    const desk = alone.servers[0]!;
    const file = (await fetch(`${desk.url}/api/usage.csv?from=2026-01-01&to=2026-01-31`)).headers.get("content-disposition");
    expect(file).toBe('attachment; filename="usage-2026-01-01-2026-01-31.csv"');
    expect(await api(desk, "GET", "usage/traces")).not.toHaveProperty("missingDevices");
  } finally {
    await alone.close();
  }
}, 60_000);
