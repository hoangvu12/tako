import { randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect } from "vite-plus/test";

import { OWN_ONLY_HEADER } from "../device-bots/serve.ts";
import { launchLinkedServers, type LinkedServer, type LinkedServers } from "./linked-servers.ts";

const turns = mkdtempSync(join(tmpdir(), "tako-device-move-"));
export const TOOL_CALLS_END_ONCE_THIS_EXISTS = join(turns, "release");
const ENGINE = { FAKE_CLAUDE_TOOL_CALLS: JSON.stringify([{ name: "Bash", input: { command: "echo working" }, hold: true }]), FAKE_CLAUDE_RELEASE: TOOL_CALLS_END_ONCE_THIS_EXISTS };

let linked: LinkedServers;
export let laptopC: LinkedServer;
export let desktopF: LinkedServer;
export let watcher: LinkedServer;

export const OWN_ONLY = { [OWN_ONLY_HEADER]: "1" };
export const CAPABILITY_KEY = "device-move-fixture-capability";

export async function api(server: LinkedServer, method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<{ status: number; body: any }> {
  const response = await fetch(`${server.url}${path}`, { method, headers: { ...headers, ...(body === undefined ? {} : { "content-type": "application/json" }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
}

export async function until<T>(ms: number, read: () => Promise<T>, done: (value: T) => boolean): Promise<T> {
  const deadline = Date.now() + ms;
  for (;;) {
    const value = await read();
    if (done(value) || Date.now() > deadline) return value;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
}

export const botsOn = async (server: LinkedServer, id: string, headers?: Record<string, string>) => ((await api(server, "GET", "/api/bots", undefined, headers)).body.bots as any[]).filter((bot) => bot.id === id);
export const botOn = async (server: LinkedServer, id: string, headers?: Record<string, string>) => (await botsOn(server, id, headers))[0];
export const lines = async (server: LinkedServer, threadId: string) => ((await api(server, "GET", `/api/threads/${threadId}/messages`)).body?.messages ?? []) as any[];
export const routinesOn = async (server: LinkedServer) => (await api(server, "GET", "/api/routines", undefined, OWN_ONLY)).body as { routines: any[]; runs: any[] };
export const move = async (botId: string) => (await api(laptopC, "GET", `/api/device-moves/${botId}`)).body.move;
export const memory = async (server: LinkedServer, botId: string) => JSON.stringify((await api(server, "GET", `/api/bots/${botId}/library`)).body?.facts ?? []);

export async function busyBot(name: string, fileBytes: number, routineAt: number) {
  const bot = (await api(laptopC, "POST", "/api/bots", { name })).body.bot as { id: string; threadId: string };
  expect((await api(laptopC, "PATCH", `/api/bots/${bot.id}`, { section: "Research", pinned: true })).status).toBe(200);
  expect((await api(laptopC, "POST", `/api/bots/${bot.id}/messages`, { text: `${name}-plan-marker` })).status).toBe(202);
  await expect.poll(async () => ({ busy: (await botOn(laptopC, bot.id)).busy, answered: (await lines(laptopC, bot.threadId)).findLast((line) => line.kind === "text")?.role === "bot" }), { timeout: 30_000, interval: 250 }).toEqual({ busy: false, answered: true });
  expect((await api(laptopC, "POST", `/api/bots/${bot.id}/library/facts`, { type: "world", fact: "Sam, the owner, drinks green tea.", meta: { kind: "person", name: "Sam" } })).status).toBe(200);
  expect((await api(laptopC, "POST", `/api/bots/${bot.id}/library/facts`, { type: "workstream", fact: "The garden plan is due in March.", meta: { name: "Garden plan" } })).status).toBe(200);
  const folder = join(laptopC.dataDir, "workspaces", bot.id, "notes");
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, "plan.txt"), "dig, plant, water\n");
  const photos = randomBytes(fileBytes);
  writeFileSync(join(folder, "photos.bin"), photos);
  const routine = (await api(laptopC, "POST", "/api/routines", { name: `${name} reminder`, prompt: "Say good morning.", botId: bot.id, schedule: { type: "once", at: routineAt } })).body.routine;
  return { ...bot, routine, photos, said: await lines(laptopC, bot.threadId) };
}

export function threeDevicesWithBots(): void {
  beforeAll(async () => {
    writeFileSync(TOOL_CALLS_END_ONCE_THIS_EXISTS, "");
    Object.assign(process.env, ENGINE);
    linked = await launchLinkedServers(["laptop-c", "desktop-f", "desktop-e"], { env: { TAKO_TEST_INTERNAL_CAPABILITY_KEY: CAPABILITY_KEY, TAKO_TEST_MOVE_UNANSWERED_MS: "6000", TAKO_TEST_LINK_CLOCK: "1" } });
    [laptopC, desktopF, watcher] = linked.servers as [LinkedServer, LinkedServer, LinkedServer];
  }, 120_000);

  afterAll(async () => {
    await linked?.close();
    for (const key of Object.keys(ENGINE)) delete process.env[key];
    rmSync(turns, { recursive: true, force: true });
  }, 60_000);
}
