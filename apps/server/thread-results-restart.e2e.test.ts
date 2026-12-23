import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vite-plus/test";

import { runControlDusk } from "../../scripts/control-dusk.ts";
import { launchLinkedServers, type LinkedServer, type LinkedServers } from "./testing/linked-servers.ts";

type Line = { role: string; kind: string; text?: string };

let linked: LinkedServers;
let desktopD: LinkedServer;
let serverA: LinkedServer;
let scratch: string;
let bot: { id: string; threadId: string };

const gate = (name: string) => join(scratch, name);
const plan = (server: LinkedServer, script: Array<Record<string, unknown>>) => writeFileSync(server.planPath, JSON.stringify({ [bot.id]: { script } }));
const BACK = { key: "back", match: ["[thread id:"], repeat: true, reply: "Noted." };
const lines = async (server: LinkedServer, threadId: string): Promise<Line[]> =>
  ((await runControlDusk(["messages", "--bot", bot.id, "--task", threadId, "--limit", "200", "--url", server.url])) as { messages: Line[] }).messages;
const handed = async (title: string) => (await lines(desktopD, bot.threadId)).filter((line) => line.role === "user" && line.text?.startsWith(`#${title} `)).map((line) => line.text);
const settle = () => runControlDusk(["wait", "--bot", bot.id, "--task", bot.threadId, "--timeout", "60", "--url", desktopD.url]);
const send = async (text: string) => {
  await settle();
  await runControlDusk(["send", "--bot", bot.id, "--task", bot.threadId, "--text", text, "--url", desktopD.url]);
};
const reportHeard = (title: string) => {
  const file = join(desktopD.dataDir, "remote-threads.json");
  const { started } = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) as { started: Array<{ title: string; state: string }> } : { started: [] };
  return started.some((thread) => thread.title === title && thread.state === "done");
};

beforeAll(async () => {
  scratch = mkdtempSync(join(tmpdir(), "dusk-results-restart-"));
  linked = await launchLinkedServers(["desktop-d", "server-a"], { scripted: true });
  [desktopD, serverA] = linked.servers as [LinkedServer, LinkedServer];
  bot = ((await (await fetch(`${desktopD.url}/api/bots?messages=0`)).json()) as { bots: Array<{ id: string; threadId: string }> }).bots[0]!;
}, 120_000);

afterAll(async () => {
  await linked?.close();
  if (scratch) rmSync(scratch, { recursive: true, force: true });
}, 60_000);

it.each(["receives", "sends"] as const)("hands back a result from another device once when the app that %s it restarts just as it arrives", async (side) => {
  const title = `Far ${side}`;
  plan(serverA, [{ key: side, match: [`Count what ${side}.`], gateFile: gate(side), reply: "4 files." }]);
  plan(desktopD, [{ key: `go-${side}`, match: [`JOB ${side}`], steps: [{ tool: "start_thread", arguments: { title, message: `Count what ${side}.`, device: "server-a" } }], reply: `Started ${side}.` }, BACK]);
  await send(`JOB ${side}`);
  await expect.poll(async () => (await lines(desktopD, bot.threadId)).some((line) => line.text === `Started ${side}.`), { timeout: 60_000 }).toBe(true);
  await settle();

  writeFileSync(gate(side), "");
  await expect.poll(() => reportHeard(title), { timeout: 60_000, interval: 20 }).toBe(true);
  const restarted = side === "receives" ? desktopD : serverA;
  await restarted.stopKeepingTailscaleOnline();
  await restarted.start();

  await expect.poll(() => handed(title), { timeout: 40_000 }).toEqual([expect.stringMatching(/^#Far \w+ on server-a finished \[thread id: [\w-]+\]:\n\n4 files\.$/)]);
  await new Promise((resolve) => setTimeout(resolve, 12_000));
  expect(await handed(title)).toHaveLength(1);
}, 180_000);

it.each(["desktop-d", "server-a"] as const)("hands back only what a thread on %s says after the restart that cut it, not what it said half-way", async (host) => {
  const title = `Slow ${host}`;
  const server = host === "desktop-d" ? desktopD : serverA;
  const halfWay = [{ tool: "send_message", arguments: { text: "Half way: 2 of 4.", end_turn: false } }];
  const slow = [
    { key: `slow-${host}`, match: [`Do the slow part ${host}.`], streamTools: true, steps: halfWay, readyFile: gate(`ready-${host}`), gateFile: gate(host), reply: "All 4 done." },
    { key: "rerun", match: ["Takodachi restarted while"], repeat: true, gateFile: gate(host), reply: "All 4 done." },
  ];
  plan(serverA, slow);
  plan(desktopD, [
    { key: `go-${host}`, match: [`SLOW ${host}`], steps: [{ tool: "start_thread", arguments: { title, message: `Do the slow part ${host}.`, ...(server === serverA ? { device: host } : {}) } }], reply: `Started ${host}.` },
    ...slow, BACK,
  ]);
  await send(`SLOW ${host}`);
  await expect.poll(() => existsSync(gate(`ready-${host}`)), { timeout: 60_000 }).toBe(true);
  await settle();
  await server.stopKeepingTailscaleOnline();
  await server.start();
  await new Promise((resolve) => setTimeout(resolve, 6_000));
  expect(await handed(title)).toEqual([]);

  writeFileSync(gate(host), "");
  await expect.poll(() => handed(title), { timeout: 60_000 }).toEqual([expect.stringMatching(/ finished \[thread id: [\w-]+\]:\n\nAll 4 done\.$/)]);
}, 180_000);
