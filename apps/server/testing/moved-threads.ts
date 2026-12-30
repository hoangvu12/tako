import { expect, vi } from "vite-plus/test";

import type { LinkedServer } from "./linked-servers.ts";
import { signInAsPerson } from "./your-computer.ts";
import { bots, folderThere, here, placeOf, there } from "./projects-on-two-computers.ts";
import { soon, type ScriptedBot } from "./scripted-bots.ts";

export async function threadIn(bot: ScriptedBot, folder: string, title: string): Promise<ScriptedBot> {
  const made = await bots.api(here, "POST", `bots/${bot.id}/tasks`, { title, cwd: folder, select: false });
  const thread = { ...bot, threadId: made.body.task.threadId as string };
  bots.script(bot, { key: `${title}-first`, match: [`${title} FIRST`], reply: "Looked at it." });
  await bots.say(thread, `${title} FIRST`);
  await soon(() => bots.ran(`${title}-first`)).toEqual(1);
  await bots.settledThread(bot, thread.threadId);
  await soon(async () => Boolean((await placeOf(here, thread.threadId))?.project)).toEqual(true);
  return thread;
}
const deviceId = async (name: string) => ((await bots.api(here, "GET", "devices")).body.devices as Array<{ id: string; name: string }>).find((one) => one.name === name)!.id;
export async function moveAsPerson(from: LinkedServer, thread: ScriptedBot, device: string): Promise<{ status: number; body: any }> {
  const response = await fetch(`${from.url}/api/bots/${thread.id}/tasks/${thread.threadId}/device`, { method: "POST", headers: { "content-type": "application/json", ...await signInAsPerson(from.url) }, body: JSON.stringify({ device }) });
  return { status: response.status, body: await response.json() };
}
export const move = (thread: ScriptedBot, device = "server-a") => moveAsPerson(here, thread, device);
export const runsThere = async (thread: ScriptedBot) => {
  const id = await deviceId("server-a");
  await vi.waitFor(async () => expect((await placeOf(here, thread.threadId))?.hostedOn).toBe(id), { timeout: 20_000, interval: 100 });
};
export const moves = async (thread: ScriptedBot) => (await bots.messages(here, thread.threadId)).flatMap(({ event }) => (event?.kind === "moved" ? [event] : []));

async function goesOnAt(server: typeof here, thread: ScriptedBot, title: string): Promise<void> {
  const key = `${title}-next`, other = server === here ? there : here;
  bots.script(thread, { key, match: [`${title} NEXT`], reply: `${title} goes on.` });
  await bots.say(thread, `${title} NEXT`);
  await soon(() => bots.turns(server).filter(({ planKey }) => planKey === key).length).toEqual(1);
  await soon(async () => (await bots.messages(here, thread.threadId)).filter(({ text }) => text === `${title} goes on.`).length).toEqual(1);
  expect(bots.turns(other).some(({ planKey }) => planKey === key)).toBe(false);
  expect((await bots.messages(here, thread.threadId)).filter(({ text }) => text === `${title} FIRST`)).toHaveLength(1);
  expect((await bots.tasks(thread)).filter(({ threadId }) => threadId === thread.threadId)).toHaveLength(1);
}

export async function stayedHere(thread: ScriptedBot, title: string, why: RegExp): Promise<void> {
  await vi.waitFor(async () => expect(await moves(thread)).toEqual([{ kind: "moved", state: "stayed", name: "server-a", why: expect.stringMatching(why) }]), { timeout: 20_000, interval: 100 });
  expect((await placeOf(here, thread.threadId))?.hostedOn).toBeUndefined();
  await goesOnAt(here, thread, title);
  expect(folderThere(thread.threadId)).toBeUndefined();
}

export async function movedThere(thread: ScriptedBot, title: string): Promise<void> {
  await runsThere(thread);
  await soon(() => moves(thread)).toEqual([{ kind: "moved", state: "moved", name: "server-a" }]);
  await goesOnAt(there, thread, title);
}
