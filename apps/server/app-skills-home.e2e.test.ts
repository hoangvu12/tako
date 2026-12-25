import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vite-plus/test";

import type { AppSkillWire, ImportableSkill } from "../../packages/shared/app-skills.ts";
import { skillMd } from "./testing/app-skills.ts";
import { launchLinkedServers, type LinkedServer, type LinkedServers } from "./testing/linked-servers.ts";

const SETTLE_MS = 20_000;
let linked: LinkedServers, desktop: LinkedServer, laptop: LinkedServer;
const homeOutsideBefore = process.env.TAKO_VERIFY_HOME_OUTSIDE;

async function api<T = any>(server: LinkedServer, method: string, path: string, body?: unknown): Promise<T> {
  const response = await fetch(`${server.url}/api${path}`, { method, headers: { "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const answer = await response.json() as T;
  expect(response.status, `${method} ${path}: ${JSON.stringify(answer)}`).toBeLessThan(300);
  return answer;
}
const list = async (server: LinkedServer) => (await api<{ skills: AppSkillWire[] }>(server, "GET", "/app-skills?updates=now")).skills;
const named = async (server: LinkedServer, name: string) => (await list(server)).find((skill) => skill.name === name);
const names = async (server: LinkedServer) => (await list(server)).map((skill) => skill.name);
const newBot = async (server: LinkedServer, name: string) => (await api<{ bot: { id: string } }>(server, "POST", "/bots", { name })).bot.id;
const onFor = async (server: LinkedServer, bot: string) =>
  (await api<{ skills: Array<{ name: string; enabled: boolean }> }>(server, "GET", `/bots/${bot}/skills`)).skills.filter((skill) => skill.enabled).map((skill) => skill.name).sort();
const until = (what: string, check: () => Promise<unknown>) => expect.poll(async () => Boolean(await check().catch(() => false)), { timeout: SETTLE_MS, interval: 250, message: what }).toBe(true);

function claudeCodeSkill(server: LinkedServer, name: string, text: string) {
  const file = join(`${server.dataDir}-home`, ".claude", "skills", name, "SKILL.md");
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
}
async function importAll(server: LinkedServer, botId?: string) {
  const { skills } = await api<{ skills: ImportableSkill[] }>(server, "GET", "/app-skills/import");
  await api(server, "POST", "/app-skills/import", { ids: skills.map((skill) => skill.id), ...(botId ? { botId } : {}) });
}

beforeAll(async () => {
  process.env.TAKO_VERIFY_HOME_OUTSIDE = "1";
  linked = await launchLinkedServers(["desktop-d", "laptop-c"]);
  [desktop, laptop] = linked.servers as [LinkedServer, LinkedServer];
}, 120_000);
afterAll(async () => {
  await linked?.close();
  if (homeOutsideBefore === undefined) delete process.env.TAKO_VERIFY_HOME_OUTSIDE;
  else process.env.TAKO_VERIFY_HOME_OUTSIDE = homeOutsideBefore;
}, 60_000);

it("joins two devices' lists when a home is picked, moves with it, and changes no bot's switches either time", async () => {
  claudeCodeSkill(desktop, "review", skillMd("review", "The desktop's way."));
  claudeCodeSkill(laptop, "review", skillMd("review", "The laptop's way."));
  claudeCodeSkill(laptop, "travel", skillMd("travel"));
  for (const server of [desktop, laptop]) claudeCodeSkill(server, "minutes", skillMd("minutes"));
  const nova = await newBot(desktop, "Nova"), moss = await newBot(desktop, "Moss"), quill = await newBot(laptop, "Quill"), rivet = await newBot(laptop, "Rivet");
  await importAll(desktop, nova);
  await importAll(laptop, quill);
  for (const name of ["minutes", "travel"]) await api(laptop, "PATCH", `/app-skills/${(await named(laptop, name))!.id}`, { everyBot: true });
  await api(laptop, "PATCH", `/bots/${rivet}/skills/minutes`, { enabled: false });
  const switches = async () => [await onFor(desktop, nova), await onFor(desktop, moss), await onFor(laptop, quill), await onFor(laptop, rivet)];
  expect(await names(desktop), "each its own list before").toEqual(["minutes", "review"]);
  expect(await switches()).toEqual([["minutes", "review"], [], ["minutes", "review", "travel"], ["travel"]]);

  const joined = ["minutes", "review", "review-claude-code", "travel"];
  const asBefore = [["minutes", "review"], [], ["minutes", "review-claude-code", "travel"], ["travel"]];
  const everywhere = (check: (skills: AppSkillWire[]) => boolean) => async () => check(await list(desktop)) && check(await list(laptop));
  const whole = everywhere((skills) => JSON.stringify(skills.map((skill) => skill.name)) === JSON.stringify(joined) && skills.every((skill) => !skill.waiting));
  await api(desktop, "PUT", "/home", { home: desktop.id });
  await until("one list on both", whole);
  expect(await switches()).toEqual(asBefore);
  for (const server of [desktop, laptop]) expect(await onFor(server, await newBot(server, "Later"))).toEqual(["minutes", "travel"]);
  expect(await api(desktop, "GET", `/app-skills/${(await named(desktop, "review-claude-code"))!.id}`)).toMatchObject({ text: skillMd("review-claude-code", "The laptop's way.", "Steps for review.") });
  claudeCodeSkill(laptop, "minutes", skillMd("minutes", "Edited on the laptop."));
  expect(await named(desktop, "minutes"), "either original can change").toMatchObject({ update: { app: "claudeCode", changedHere: false } });

  const mainBot = (await api<{ bots: Array<{ id: string; defaultBot?: unknown }> }>(desktop, "GET", "/bots?messages=0")).bots.find((bot) => bot.defaultBot)!.id;
  await api(desktop, "PUT", "/home", { home: laptop.id });
  await until("the laptop is home", async () => (await api<{ home: string }>(desktop, "GET", "/home")).home === laptop.id);
  await until("the same list on both", whole);
  await until("the main bot has moved", async () => (await api(desktop, "GET", `/device-moves/${mainBot}`)).move?.state === "moved");
  expect(await switches()).toEqual(asBefore);

  claudeCodeSkill(laptop, "travel", skillMd("travel", "Plans trips and checks prices."));
  const travel = await named(desktop, "travel");
  expect(travel, "another device has the newer original").toMatchObject({ update: { app: "claudeCode", changedHere: false } });
  await api(desktop, "POST", `/app-skills/${travel!.id}/update`, {});
  await until("the update on both", everywhere((skills) => skills.some((skill) => skill.description === "Plans trips and checks prices." && !skill.waiting && !skill.update)));
  await api(desktop, "DELETE", `/app-skills/${(await named(desktop, "review"))!.id}`);
  await until("gone from both", everywhere((skills) => !skills.some((skill) => skill.name === "review")));
  expect(await switches()).toEqual([["minutes"], [], ["minutes", "review-claude-code", "travel"], ["travel"]]);
}, 120_000);
