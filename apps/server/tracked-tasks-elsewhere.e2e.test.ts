import { writeFileSync } from "node:fs";
import { afterAll, beforeAll, expect, it } from "vite-plus/test";

import type { MissingDevices } from "../../packages/shared/device-link.ts";
import type { TrackedTaskView } from "../../packages/shared/tracked-task-view.ts";
import { launchLinkedServers, type LinkedServer, type LinkedServers } from "./testing/linked-servers.ts";
import { openSse } from "./testing/sse.ts";

const POLL = { timeout: 20_000, interval: 250 };
type Bot = { id: string; threadId: string };

let linked: LinkedServers;
let desktop: LinkedServer;
let studio: LinkedServer;

async function ok<T>(server: LinkedServer, method: string, path: string, body?: unknown): Promise<T> {
  const response = await fetch(`${server.url}${path}`, { method, headers: { "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const answer = await response.json() as T;
  expect(response.status, `${method} ${path}: ${JSON.stringify(answer)}`).toBeLessThan(300);
  return answer;
}
const made = async (server: LinkedServer, name: string) => (await ok<{ bot: Bot }>(server, "POST", "/api/bots", { name })).bot;
const list = (server: LinkedServer) => ok<{ tasks: TrackedTaskView[] } & MissingDevices>(server, "GET", "/api/tracked-tasks");
const titles = async (server: LinkedServer) => (await list(server)).tasks.map(({ title, status }) => `${title}: ${status}`).sort();

async function records(server: LinkedServer, bot: Bot, title: string, key: string): Promise<void> {
  writeFileSync(server.planPath, JSON.stringify({ [bot.id]: { script: [{ key: title, match: [title], reply: "Done.", steps: [
    { tool: "create_tracked_tasks", arguments: { tasks: [{ title, body: "Ready to read\nprivate: ask about the price" }] } },
    { tool: "update_tracked_tasks", arguments: { updates: [{ key, version: 1, status: "for-review" }] } },
  ] }] } }));
  await ok(server, "POST", `/api/bots/${bot.id}/messages`, { text: title });
}

beforeAll(async () => {
  linked = await launchLinkedServers(["desktop", "studio"], { scripted: true });
  [desktop, studio] = linked.servers as [LinkedServer, LinkedServer];
}, 120_000);
afterAll(async () => { await linked?.close(); }, 60_000);

it("lists the tasks of bots on every device, follows and finishes one from another device, and keeps the rest when a device is off", async () => {
  const [writer, scout] = await Promise.all([made(desktop, "Writer"), made(studio, "Scout")]);
  await expect.poll(async () => (await ok<{ bots: Bot[] }>(desktop, "GET", "/api/bots?messages=0")).bots.some(({ id }) => id === scout.id), POLL).toBe(true);
  const live = await openSse(`${desktop.url}/api/events`);
  let read = 0, onScreen: string[] = [];
  const followed = async () => {
    const told = live.frames.filter(({ kind }) => kind === "trackedTasks" || kind === "lists.stale").length;
    if (told > read) {
      read = told;
      onScreen = await titles(desktop);
    }
    return onScreen;
  };
  try {
    await Promise.all([records(desktop, writer, "Venue shortlist", "WRI-1"), records(studio, scout, "Price check", "SCO-1")]);
    await expect.poll(followed, POLL).toEqual(["Price check: review", "Venue shortlist: review"]);
    expect(await list(desktop)).toMatchObject({ missingDevices: [] });
    expect(JSON.stringify(await list(desktop))).not.toContain("ask about the price");

    await ok(desktop, "POST", `/api/bots/${scout.id}/tracked-tasks/SCO-1/finish`);
    await expect.poll(() => titles(studio), POLL).toEqual(["Price check: done", "Venue shortlist: review"]);
    await expect.poll(followed, POLL).toEqual(["Price check: done", "Venue shortlist: review"]);
  } finally {
    live.close();
  }

  await studio.stop();
  expect(await list(desktop)).toMatchObject({ tasks: [{ botId: writer.id, title: "Venue shortlist" }], missingDevices: [{ id: studio.id, name: "studio" }] });
}, 120_000);
