import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, expect, vi } from "vite-plus/test";

import { OWN_ONLY_HEADER } from "../device-bots/serve.ts";
import { launchLinkedServers, type LinkedServer, type LinkedServers } from "./linked-servers.ts";

export const POLL = { timeout: 60_000, interval: 250 };
const homeOutsideBefore = process.env.TAKO_VERIFY_HOME_OUTSIDE;
const GONE = { status: 503, error: "Gone." };

let linked: LinkedServers;
export let laptopC: LinkedServer;
export let desktopF: LinkedServer;
export let deskA: LinkedServer;
export const lettingThrough: Array<() => void> = [];

export async function api(server: LinkedServer, method: string, path: string, body?: unknown): Promise<{ status: number; body: any }> {
  const response = await fetch(`${server.url}/api/${path}`, { method, headers: { [OWN_ONLY_HEADER]: "1", "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  return { status: response.status, body: await response.json() };
}
export async function ok(...asked: Parameters<typeof api>): Promise<any> {
  const answer = await api(...asked);
  expect(answer.status, `${asked[1]} ${asked[2]}: ${JSON.stringify(answer.body)}`).toBeLessThan(300);
  return answer.body;
}
export const botOn = async (server: LinkedServer, id: string) => ((await ok(server, "GET", "bots?messages=0")).bots as any[]).find((bot) => bot.id === id);
export const livesOn = async (id: string) => (await Promise.all(linked.servers.map(async (server) => { const bot = await botOn(server, id); return bot && !bot.movedTo ? [server.host] : []; }))).flat();
export const moveState = async (id: string) => (await ok(laptopC, "GET", `device-moves/${id}`)).move?.state;
export const routineOn = async (server: LinkedServer, bot: string) => ((await ok(server, "GET", "routines")).routines as any[]).filter((one) => one.botId === bot).map((one) => one.enabled);
export const waitsOn = async (server: LinkedServer, bot: string) => ((await ok(server, "GET", "waits")).waits as any[]).filter((wait) => wait.botId === bot).map((wait) => wait.label);
export const heard = async (server: LinkedServer, bot: string) => ((await ok(server, "GET", "notifications")).notifications as any[]).filter((one) => one.botId === bot).map((one) => one.body as string);
export const asideOn = (server: LinkedServer, name: string) => { const folder = join(server.dataDir, "set-aside-bots"); return existsSync(folder) ? readdirSync(folder).filter((one) => one.startsWith(`${name} `)).map((one) => join(folder, one)) : []; };
export const wireTo = (server: LinkedServer) => linked.wires[linked.servers.indexOf(server)]!;
export const gone = (server: LinkedServer, routes: string[]) => { const back = wireTo(server).answerInstead(({ route }) => routes.includes(route), GONE); lettingThrough.push(back); return back; };

export async function botWithItsThings(name: string) {
  const { bot } = await ok(laptopC, "POST", "bots", { name });
  await ok(laptopC, "POST", "routines", { name: "Morning note", prompt: "Say good morning.", botId: bot.id, schedule: { type: "daily", time: "09:00", weekdays: [1], timezone: "UTC" } });
  writeFileSync(laptopC.planPath, JSON.stringify({ [bot.id]: { script: [{ key: "wait", match: ["Wait for lunch"], reply: "Done.", steps: [{ tool: "wait_until", arguments: { label: "lunch", kind: "time", minutes: 600 } }] }] } }));
  await ok(laptopC, "POST", `bots/${bot.id}/messages`, { text: "Wait for lunch" });
  await expect.poll(() => waitsOn(laptopC, bot.id), POLL).toEqual(["lunch"]);
  await expect.poll(async () => (await botOn(laptopC, bot.id)).busy, POLL).toBe(false);
  mkdirSync(join(laptopC.dataDir, "workspaces", bot.id), { recursive: true });
  writeFileSync(join(laptopC.dataDir, "workspaces", bot.id, "plan.txt"), "dig");
  return bot as { id: string; threadId: string };
}
export const startMove = (bot: { id: string }) => ok(laptopC, "POST", `device-moves/${bot.id}`, { deviceId: desktopF.id });

export function threeDevicesOneMayDisappear(env: NodeJS.ProcessEnv = {}): void {
  beforeAll(async () => {
    process.env.TAKO_VERIFY_HOME_OUTSIDE = "1";
    linked = await launchLinkedServers(["laptop-c", "desktop-f", "desk-a"], { scripted: true, wires: true, env: { TAKO_TEST_MOVE_UNANSWERED_MS: "6000", ...env } });
    [laptopC, desktopF, deskA] = linked.servers as [LinkedServer, LinkedServer, LinkedServer];
    await vi.waitFor(() => ok(laptopC, "PUT", "home", { home: laptopC.id }), POLL);
  }, 120_000);
  afterEach(() => { for (const letThrough of lettingThrough.splice(0)) letThrough(); });
  afterAll(async () => {
    await linked?.close();
    if (homeOutsideBefore === undefined) delete process.env.TAKO_VERIFY_HOME_OUTSIDE;
    else process.env.TAKO_VERIFY_HOME_OUTSIDE = homeOutsideBefore;
  }, 60_000);
}
