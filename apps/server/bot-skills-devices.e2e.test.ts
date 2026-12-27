import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterAll, beforeAll, describe, expect, it, vi } from "vite-plus/test";

import { runControlTako } from "../../scripts/control-tako.ts";
import { skillMd } from "./testing/app-skills.ts";
import { removeTempDir } from "./testing/cleanup.ts";
import { openSse } from "./testing/sse.ts";
import { launchLinkedServers, recentlyOfflineError, type LinkedServer, type LinkedServers } from "./testing/linked-servers.ts";

type Bot = { id: string; threadId: string };
type Turn = { planKey?: string; evidence: Array<{ step?: unknown; response?: { result?: { content: Array<{ text: string }>; isError?: boolean } } }> };
type Step = Record<string, unknown> & { tool?: "skill_manage" };

const POLL = { timeout: 60_000, interval: 250 };
const LINK = "https://raw.githubusercontent.com/acme/skills/main/SKILL.md";
const site = mkdtempSync(join(tmpdir(), "tako-skill-site-"));

let linked: LinkedServers, deviceA: LinkedServer, deviceB: LinkedServer;
let lead: Bot, nova: Bot, courier: Bot;

async function api(server: LinkedServer, method: string, path: string, body?: unknown): Promise<any> {
  const response = await fetch(`${server.url}${path}`, { method, headers: { "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const text = await response.text();
  expect(response.status, `${method} ${path}: ${text}`).toBeLessThan(300);
  return text ? JSON.parse(text) : null;
}
type Listed = { name: string; description: string; enabled: boolean };
const own = async (server: LinkedServer, bot: Bot): Promise<Listed[]> => (await api(server, "GET", `/api/bots/${bot.id}/skills`)).skills;
const on = async (server: LinkedServer, bot: Bot) => (await own(server, bot)).filter((skill) => skill.enabled).map((skill) => skill.name).sort();
const switches = async () => ({ Lead: await on(deviceA, lead), Nova: await on(deviceA, nova), Courier: await on(deviceB, courier) });

async function ask(text: string, steps: Step[]): Promise<Array<{ text: string; error: boolean }>> {
  const script = steps.map(({ tool = "manage_bot_skills", ...args }) => ({ tool, arguments: args, anyOutcome: true }));
  writeFileSync(deviceA.planPath, JSON.stringify({ [lead.id]: { script: [{ key: text, match: [text], steps: script, reply: "Done." }] } }));
  await api(deviceA, "POST", `/api/bots/${lead.id}/messages`, { text });
  const evidence = `${deviceA.planPath}.evidence.jsonl`;
  const turn = () => (existsSync(evidence) ? readFileSync(evidence, "utf8").trim().split("\n").filter(Boolean).map((line) => JSON.parse(line) as Turn) : []).find((one) => one.planKey === text);
  await vi.waitFor(() => { if (!turn()) throw new Error(`Lead has not taken the turn: ${text}`); }, POLL);
  await runControlTako(["wait", "--bot", lead.id, "--task", lead.threadId, "--timeout", "60", "--url", deviceA.url]);
  return turn()!.evidence.flatMap(({ step, response }) => step && response?.result
    ? [{ text: response.result.content.map((part) => part.text).join("\n"), error: response.result.isError === true }] : []);
}
const cards = async () => ((await api(deviceA, "GET", `/api/threads/${lead.threadId}/messages?limit=100`)).messages as any[]).flatMap((message) => (message.card?.autoApplied ? [message.card] : []));
const undoLast = async () => api(deviceA, "POST", `/api/threads/${lead.threadId}/undo`, { requestId: (await cards()).at(-1).requestId });

beforeAll(async () => {
  mkdirSync(join(site, "acme", "skills", "main"), { recursive: true });
  writeFileSync(join(site, "acme", "skills", "main", "SKILL.md"), skillMd("packing", "Packs a bag."));
  linked = await launchLinkedServers(["device-a", "device-b"], { scripted: true,
    env: { TAKO_TEST_SKILL_SITE: site, NODE_OPTIONS: `--import ${pathToFileURL(join(import.meta.dirname, "testing", "skill-site.mjs")).href}` } });
  [deviceA, deviceB] = linked.servers as [LinkedServer, LinkedServer];
  await api(deviceA, "PUT", "/api/home", { home: deviceA.id });
  lead = (await api(deviceA, "POST", "/api/bots", { name: "Lead" })).bot;
  nova = (await api(deviceA, "POST", "/api/bots", { name: "Nova" })).bot;
  courier = (await api(deviceB, "POST", "/api/bots", { name: "Courier" })).bot;
  await vi.waitFor(async () => {
    if (!(await api(deviceA, "GET", "/api/bots?messages=0")).bots.some((bot: { id: string }) => bot.id === courier.id)) throw new Error("device-a does not list Courier yet");
  }, POLL);
}, 240_000);

afterAll(async () => {
  await linked?.close();
  await removeTempDir(site);
}, 60_000);

async function openPage(server: LinkedServer, bot: Bot): Promise<{ names: () => Promise<string[]>; close: () => void }> {
  const live = await openSse(`${server.url}/api/events`);
  let read = 0, onScreen = await on(server, bot);
  return {
    async names() {
      const told = live.frames.filter(({ kind }) => kind === "skills").length;
      if (told > read) [read, onScreen] = [told, await on(server, bot)];
      return onScreen;
    },
    close: () => live.close(),
  };
}

describe("asking a bot about its skills and those of bots here and on another Device", () => {
  it("adds, gives, changes, switches and removes them in one message each, and Undo takes it back", async () => {
    const onDeviceB = await openPage(deviceB, courier);

    await ask(`add this skill: ${LINK}`, [{ action: "add", source: LINK }]);
    expect(await switches()).toEqual({ Lead: ["packing"], Nova: [], Courier: [] });
    await ask("write a travel skill for Courier", [{ action: "add", bots: ["Courier"], skill_md: skillMd("travel") }]);
    expect(await switches()).toEqual({ Lead: ["packing"], Nova: [], Courier: ["travel"] });
    await expect.poll(onDeviceB.names, POLL).toEqual(["travel"]);
    onDeviceB.close();
    const [listed] = await ask("which skills does Courier have?", [{ action: "list", bots: ["Courier"] }]);
    expect(listed!.text).toContain("- travel (on): Does travel.");

    await ask("give Nova and Courier the packing skill", [{ action: "enable", skills: ["packing"], bots: ["Nova", "Courier"] }]);
    expect(await switches()).toEqual({ Lead: ["packing"], Nova: ["packing"], Courier: ["packing", "travel"] });

    await ask("change your packing skill so it also checks the weather", [{ tool: "skill_manage", action: "update", skill_name: "packing", skill_md: skillMd("packing", "Packs for the weather."), source: "conversation" }]);
    const packing = async () => [(await own(deviceA, lead))[0]!.description, (await own(deviceB, courier))[0]!.description];
    expect(await packing(), "each has its own").toEqual(["Packs for the weather.", "Packs a bag."]);
    await undoLast();
    expect(await packing()).toEqual(["Packs a bag.", "Packs a bag."]);

    await ask("turn it off for Courier", [{ action: "disable", skills: ["packing"], bots: ["Courier"] }]);
    expect((await switches()).Courier).toEqual(["travel"]);
    await ask("remove Courier's travel skill", [{ action: "remove", skills: ["travel"], bots: ["Courier"] }]);
    expect((await own(deviceB, courier)).map((skill) => skill.name)).toEqual(["packing"]);
    await undoLast();
    expect((await switches()).Courier).toEqual(["travel"]);
    expect((await cards()).map((card) => card.skillsChange?.did ?? card.skillRequest?.action)).toEqual(["add", "add", "enable", "update", "disable", "remove"]);
  }, 240_000);

  it("with that Device off, names it and says nothing was changed", async () => {
    await deviceB.stop();
    try {
      const [refused] = await ask("take travel away from Courier", [{ action: "disable", skills: ["travel"], bots: ["Courier"] }]);
      expect(refused!.error).toBe(true);
      expect(refused!.text).toMatch(recentlyOfflineError("device-b", ". Courier runs there, so nothing was changed for it."));
    } finally {
      await deviceB.start();
    }
  }, 180_000);
});
