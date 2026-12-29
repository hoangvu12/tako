import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, expect } from "vite-plus/test";

import { OWN_ONLY_HEADER } from "../device-bots/serve.ts";
import { launchLinkedServers, type LinkedServer, type LinkedServers } from "./linked-servers.ts";
import { alwaysAllowBotsOn } from "./your-computer.ts";

export const FAKE_MCP = fileURLToPath(new URL("./fake-mcp-server.ts", import.meta.url));
export const scratch = mkdtempSync(join(tmpdir(), "tako-move-keeps-"));
export const OWN_ONLY = { [OWN_ONLY_HEADER]: "1" };
export const POLL = { timeout: 60_000, interval: 250 };

export let linked: LinkedServers;
export let laptopC: LinkedServer;
export let desktopF: LinkedServer;

const capProbeBots = new Map<LinkedServer, string>();
type Bot = { id: string; threadId: string };

export async function api(server: LinkedServer, method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<{ status: number; body: any }> {
  const response = await fetch(`${server.url}${path}`, { method, headers: { ...headers, "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
}

export async function ok(server: LinkedServer, method: string, path: string, body?: unknown, headers?: Record<string, string>): Promise<any> {
  const answer = await api(server, method, path, body, headers);
  expect(answer.status, `${method} ${path}: ${JSON.stringify(answer.body)}`).toBeLessThan(300);
  return answer.body;
}

export const made = async (name: string): Promise<Bot> => (await ok(laptopC, "POST", "/api/bots", { name })).bot;
export const recordOn = async (server: LinkedServer, bot: Bot) => ((await ok(server, "GET", "/api/bots?messages=0", undefined, OWN_ONLY)).bots as any[]).find((one) => one.id === bot.id);
export const waitsOn = async (server: LinkedServer, bot: Bot) => ((await ok(server, "GET", "/api/waits", undefined, OWN_ONLY)).waits as any[]).filter((wait) => wait.botId === bot.id);
export const cardOf = async (server: LinkedServer, bot: Bot, label: string) =>
  ((await ok(server, "GET", `/api/threads/${bot.threadId}/messages?limit=100`, undefined, OWN_ONLY)).messages as any[]).find((message) => message.card?.waitRequest?.label === label)?.card;
export const moveOf = async (server: LinkedServer, bot: Bot) => (await ok(server, "GET", `/api/device-moves/${bot.id}`)).move;

type Step = { tool: string; arguments: object; delayMs?: number; expectError?: true; anyOutcome?: true };
export async function says(server: LinkedServer, bot: Bot, text: string, steps: Step[]): Promise<void> {
  writeFileSync(server.planPath, JSON.stringify({ [bot.id]: { script: [{ key: text, match: [text], steps, reply: "Done." }] } }));
  await ok(server, "POST", `/api/bots/${bot.id}/messages`, { text });
}
export const idle = (server: LinkedServer, bot: Bot) => expect.poll(async () => (await recordOn(server, bot)).busy, POLL).toBe(false);

const capsOn = (server: LinkedServer) => ok(server, "PUT", "/api/usage/caps", { kind: "bot", id: capProbeBots.get(server), usd: null }, OWN_ONLY);

export async function kept(server: LinkedServer, bot: Bot) {
  const { limitMode, readsOtherChats, peers } = await recordOn(server, bot);
  const { bots: picks } = await ok(server, "GET", "/api/connectors/account-choices", undefined, OWN_ONLY);
  const tasks = ((await ok(server, "GET", "/api/tracked-tasks", undefined, OWN_ONLY)).tasks as any[]).filter((task) => task.botId === bot.id);
  return {
    record: { limitMode, readsOtherChats, peers },
    accounts: picks[bot.id],
    cap: (await capsOn(server)).bots[bot.id],
    waits: (await waitsOn(server, bot)).filter((wait) => wait.label !== "the export"),
    tasks: tasks.map(({ key, title, status }) => ({ key, title, status })),
  };
}

export async function moved(bot: Bot, from: LinkedServer, to: LinkedServer, confirm?: string): Promise<void> {
  await ok(from, "POST", `/api/device-moves/${bot.id}`, { deviceId: to.id, confirm });
  await expect.poll(async () => await moveOf(from, bot), POLL).toEqual({ state: "moved", device: { id: to.id, name: to.host } });
}

export function twoDevicesThatMoveBots(): void {
  beforeAll(async () => {
    linked = await launchLinkedServers(["laptop-c", "desktop-f"], { scripted: true, wires: true, env: { TAKO_TEST_LINK_CLOCK: "1" } });
    await alwaysAllowBotsOn(linked.servers);
    [laptopC, desktopF] = linked.servers as [LinkedServer, LinkedServer];
    for (const server of linked.servers) capProbeBots.set(server, (await ok(server, "POST", "/api/bots", { name: "Cap probe" })).bot.id);
  }, 120_000);

  afterAll(async () => {
    await linked?.close();
    rmSync(scratch, { recursive: true, force: true });
  }, 60_000);
}
