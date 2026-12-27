import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterAll, beforeAll, expect, it, vi } from "vite-plus/test";

import { launchLinkedServers, type LinkedServer, type LinkedServers } from "./testing/linked-servers.ts";
import { launchRestartableServer } from "./testing/restartable-server.ts";
import { openSse } from "./testing/sse.ts";

const POLL = { timeout: 20_000, interval: 250 };

interface Fact { id: string; text: string; learnedAt: number; state: string }
interface Reply { http: number; facts?: Fact[]; shared?: Fact[]; fact?: Fact; undo?: string; forgotten?: number; bot?: { id: string }; bots?: { id: string }[] }

async function api(server: { url: string }, method: string, path: string, body?: unknown): Promise<Reply> {
  const res = await fetch(`${server.url}/api/${path}`, { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { ...(await res.json().catch(() => ({})) as object), http: res.status };
}

const live = (facts: Fact[] | undefined) => (facts ?? []).filter((fact) => fact.state === "live").map((fact) => fact.text).sort();

async function homeHearsLaptop(): Promise<void> {
  const window = await openSse(`${home.url}/api/events`);
  try {
    let maxConcurrentPerBot = 3;
    await vi.waitFor(async () => {
      await api(laptop, "PATCH", "config", { threads: { maxConcurrentPerBot: maxConcurrentPerBot++ } });
      await window.until((frame) => frame.kind === "list.changed" && frame.list === "settings" && frame.relayedFrom === laptop.id, 1_000);
    }, POLL);
  } finally {
    window.close();
  }
}

let linked: LinkedServers;
let home: LinkedServer;
let laptop: LinkedServer;
let botId: string;

beforeAll(async () => {
  linked = await launchLinkedServers(["home-a", "laptop-c"]);
  [home, laptop] = linked.servers as [LinkedServer, LinkedServer];
  await api(home, "PUT", "home", { home: home.id });
  botId = (await api(laptop, "POST", "bots", { name: "Scout" })).bot!.id;
  await vi.waitFor(async () => {
    if (!(await api(home, "GET", "bots?messages=0")).bots!.some((one) => one.id === botId)) throw new Error("Home does not list the laptop's bot yet");
  }, POLL);
  await homeHearsLaptop();
}, 120_000);

afterAll(async () => { await linked?.close(); }, 60_000);

it("adds, changes and forgets the memories of a bot on another device, and a window on this device hears each change", async () => {
  const library = `bots/${botId}/library`;
  const window = await openSse(`${home.url}/api/events`);
  const hears = async (change: () => Promise<Reply>): Promise<Reply> => {
    window.frames.length = 0;
    const reply = await change();
    expect(reply.http).toBe(200);
    await window.until((frame) => frame.kind === "list.changed" && frame.list === "memory" && frame.relayedFrom === laptop.id, POLL.timeout);
    return reply;
  };
  const onBoth = async (own: string[], shared: string[] = []) => {
    for (const server of [home, laptop]) {
      const view = await api(server, "GET", library);
      expect([live(view.facts), live(view.shared)], server.host).toEqual([own, shared]);
    }
  };
  try {
    for (const fact of ["Tea is at four.", "The gate code is on the fridge.", "Plays the cello."]) await hears(() => api(home, "POST", `${library}/facts`, { type: "behavior", fact }));
    await hears(() => api(home, "POST", `${library}/facts`, { type: "user_profile", fact: "Lives in Lisbon." }));
    await onBoth(["Plays the cello.", "Tea is at four.", "The gate code is on the fridge."], ["Lives in Lisbon."]);

    const tea = (await api(home, "GET", library)).facts!.find((fact) => fact.text === "Tea is at four.")!;
    const changed = await hears(() => api(home, "PATCH", `${library}/facts/${tea.id}`, { text: "Tea is at five." }));
    expect(changed.fact).toMatchObject({ id: tea.id, text: "Tea is at five.", learnedAt: tea.learnedAt });
    await onBoth(["Plays the cello.", "Tea is at five.", "The gate code is on the fridge."], ["Lives in Lisbon."]);

    const gone = await hears(() => api(home, "DELETE", `${library}/facts/${tea.id}`));
    await onBoth(["Plays the cello.", "The gate code is on the fridge."], ["Lives in Lisbon."]);
    await hears(() => api(home, "POST", `${library}/undo/${gone.undo}`));
    await onBoth(["Plays the cello.", "Tea is at five.", "The gate code is on the fridge."], ["Lives in Lisbon."]);

    const view = await api(home, "GET", library);
    const forgot = await hears(() => api(home, "POST", `${library}/forget`, { ids: [...view.facts!, ...view.shared!].map((fact) => fact.id) }));
    expect(forgot.forgotten).toBe(4);
    await onBoth([]);
  } finally {
    window.close();
  }
}, 120_000);

it("shows the lines of a bot that was left on its old memory files as memories with their old days after a start", async () => {
  const server = await launchRestartableServer();
  try {
    const scout = (await api(server, "POST", "bots", { name: "Scout" })).bot!.id;
    await server.stop();
    const workspace = join(server.dataDir, "workspaces", scout);
    mkdirSync(join(workspace, "memory"), { recursive: true });
    writeFileSync(join(workspace, "MEMORY.md"), "# Memory\n\n- 2026-06-10 \u00b7 Lives in Porto\n- 2026-08-02 \u00b7 Plays the cello\n");
    writeFileSync(join(workspace, "memory", "trips.md"), "---\ntitle: Trips\n---\n- 2026-04-02 \u00b7 Kyoto in April 2026 with Sam\n");
    const db = new DatabaseSync(join(server.dataDir, "messages.db"));
    try {
      db.prepare("INSERT INTO library_scopes (scope, generation, revision, imported_at, report) VALUES (?, 'legacy', 1, ?, ?) ON CONFLICT(scope) DO UPDATE SET generation = 'legacy', report = excluded.report")
        .run(`bot:${scout}`, Date.UTC(2026, 11, 20), JSON.stringify({ rolledBack: true, at: Date.UTC(2026, 11, 20) }));
    } finally {
      db.close();
    }
    await server.start();
    await vi.waitFor(async () => {
      const view = await api(server, "GET", `bots/${scout}/library`);
      expect((view.facts ?? []).filter((fact) => fact.state === "live").map((fact) => [fact.text, new Date(fact.learnedAt).toISOString().slice(0, 10)]).sort()).toEqual([
        ["Kyoto in April 2026 with Sam", "2026-04-02"], ["Lives in Porto", "2026-06-10"], ["Plays the cello", "2026-08-02"],
      ]);
    }, POLL);
  } finally {
    await server.close();
  }
}, 120_000);
