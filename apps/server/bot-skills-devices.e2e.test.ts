import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterAll, beforeAll, describe, expect, it, vi } from "vite-plus/test";

import type { AppSkillWire } from "../../packages/shared/app-skills.ts";
import { runControlDusk } from "../../scripts/control-dusk.ts";
import { skillMd } from "./testing/app-skills.ts";
import { removeTempDir } from "./testing/cleanup.ts";
import { openSse } from "./testing/sse.ts";
import { launchLinkedServers, recentlyOfflineError, type LinkedServer, type LinkedServers } from "./testing/linked-servers.ts";

type Bot = { id: string; threadId: string };
type Turn = { planKey?: string; evidence: Array<{ step?: unknown; response?: { result?: { content: Array<{ text: string }>; isError?: boolean } } }> };
type Step = Record<string, unknown> & { tool?: "skill_manage" };

const POLL = { timeout: 60_000, interval: 250 };
const LINK = "https://raw.githubusercontent.com/acme/skills/main/SKILL.md";
const site = mkdtempSync(join(tmpdir(), "dusk-skill-site-"));

let linked: LinkedServers, deviceA: LinkedServer, deviceB: LinkedServer;
let lead: Bot, nova: Bot, courier: Bot;

async function api(server: LinkedServer, method: string, path: string, body?: unknown): Promise<any> {
  const response = await fetch(`${server.url}${path}`, { method, headers: { "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const text = await response.text();
  expect(response.status, `${method} ${path}: ${text}`).toBeLessThan(300);
  return text ? JSON.parse(text) : null;
}
const list = async (server: LinkedServer): Promise<AppSkillWire[]> => (await api(server, "GET", "/api/app-skills")).skills;
const names = async (server: LinkedServer) => (await list(server)).map((skill) => skill.name);
const on = async (server: LinkedServer, bot: Bot) => ((await api(server, "GET", `/api/bots/${bot.id}/skills`)).skills as Array<{ name: string; enabled: boolean }>).filter((skill) => skill.enabled).map((skill) => skill.name).sort();
const switches = async () => ({ Lead: await on(deviceA, lead), Nova: await on(deviceA, nova), Courier: await on(deviceB, courier) });

function claudeCodeSkill(name: string, text = skillMd(name)) {
  const file = join(deviceA.dataDir, ".claude", "skills", name, "SKILL.md");
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
}

/** The person writes `text` to Lead, which makes these calls; what each one answered. */
async function ask(text: string, steps: Step[]): Promise<Array<{ text: string; error: boolean }>> {
  const script = steps.map(({ tool = "manage_bot_skills", ...args }) => ({ tool, arguments: args, anyOutcome: true }));
  writeFileSync(deviceA.planPath, JSON.stringify({ [lead.id]: { script: [{ key: text, match: [text], steps: script, reply: "Done." }] } }));
  await api(deviceA, "POST", `/api/bots/${lead.id}/messages`, { text });
  const evidence = `${deviceA.planPath}.evidence.jsonl`;
  const turn = () => (existsSync(evidence) ? readFileSync(evidence, "utf8").trim().split("\n").filter(Boolean).map((line) => JSON.parse(line) as Turn) : []).find((one) => one.planKey === text);
  await vi.waitFor(() => { if (!turn()) throw new Error(`Lead has not taken the turn: ${text}`); }, POLL);
  await runControlDusk(["wait", "--bot", lead.id, "--task", lead.threadId, "--timeout", "60", "--url", deviceA.url]);
  return turn()!.evidence.flatMap(({ step, response }) => step && response?.result
    ? [{ text: response.result.content.map((part) => part.text).join("\n"), error: response.result.isError === true }] : []);
}
const cards = async () => ((await api(deviceA, "GET", `/api/threads/${lead.threadId}/messages?limit=100`)).messages as any[]).flatMap((message) => (message.card?.autoApplied ? [message.card] : []));
const undoLast = async () => api(deviceA, "POST", `/api/threads/${lead.threadId}/undo`, { requestId: (await cards()).at(-1).requestId });

beforeAll(async () => {
  mkdirSync(join(site, "acme", "skills", "main"), { recursive: true });
  writeFileSync(join(site, "acme", "skills", "main", "SKILL.md"), skillMd("packing", "Packs a bag."));
  linked = await launchLinkedServers(["device-a", "device-b"], { scripted: true,
    env: { DUSK_TEST_SKILL_SITE: site, NODE_OPTIONS: `--import ${pathToFileURL(join(import.meta.dirname, "testing", "skill-site.mjs")).href}` } });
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

/** The names on a Skills page left open on `server`: read again only when the server says the list changed. */
async function openPage(server: LinkedServer): Promise<{ names: () => Promise<string[]>; close: () => void }> {
  const live = await openSse(`${server.url}/api/events`);
  let read = 0, onScreen = await names(server);
  return {
    async names() {
      const told = live.frames.filter(({ kind }) => kind === "skills").length;
      if (told > read) [read, onScreen] = [told, await names(server)];
      return onScreen;
    },
    close: () => live.close(),
  };
}

describe("asking a bot about the app's skills, for bots here and on another Device", () => {
  it("does everything the Skills page does, in one message each, and Undo takes it back", async () => {
    for (const name of ["pdf", "travel", "changelog"]) claudeCodeSkill(name);
    const onDeviceB = await openPage(deviceB);

    await ask("import my pdf skill from Claude Code", [{ action: "import", skills: ["pdf"], source: "Claude Code" }]);
    expect(await switches()).toEqual({ Lead: ["pdf"], Nova: [], Courier: [] });

    await ask("import all of them for Courier", [{ action: "import", bots: ["Courier"] }]);
    expect(await switches()).toEqual({ Lead: ["pdf"], Nova: [], Courier: ["changelog", "travel"] });
    const courierOnDeviceA = async () => (await api(deviceA, "GET", "/api/bots?messages=0")).bots.find((bot: { id: string }) => bot.id === courier.id);
    await expect.poll(async () => (await courierOnDeviceA()).skillsOn?.length, POLL).toBe(2);

    await ask(`add this skill: ${LINK}`, [{ action: "add", source: LINK }]);
    expect(await switches()).toEqual({ Lead: ["packing", "pdf"], Nova: [], Courier: ["changelog", "travel"] });
    await expect.poll(onDeviceB.names, POLL).toEqual(["changelog", "packing", "pdf", "travel"]);
    onDeviceB.close();

    claudeCodeSkill("pdf", skillMd("pdf", "Reads and fills in PDFs."));
    claudeCodeSkill("changelog", skillMd("changelog", "Writes a short changelog."));
    const [listed] = await ask("what skills do we have, and who uses the travel skill?", [{ action: "list" }]);
    expect(listed!.text).toContain("- travel (on for Courier): Does travel.");
    expect(listed!.text).toContain("- pdf (on for Lead; newer in Claude Code)");

    await ask("update my skills", [{ action: "update" }]);
    expect((await list(deviceA)).map((skill) => [skill.name, skill.description, skill.update])).toEqual([
      ["changelog", "Writes a short changelog.", undefined], ["packing", "Packs a bag.", undefined], ["pdf", "Reads and fills in PDFs.", undefined], ["travel", "Does travel.", undefined]]);

    await ask("change my travel skill so it also checks prices", [{ tool: "skill_manage", action: "update", skill_name: "travel", skill_md: skillMd("travel", "Plans trips and checks prices."), source: "conversation" }]);
    await expect.poll(async () => (await list(deviceB)).find((skill) => skill.name === "travel")?.description, POLL).toBe("Plans trips and checks prices.");
    await undoLast();
    await expect.poll(async () => (await list(deviceB)).find((skill) => skill.name === "travel")?.description, POLL).toBe("Does travel.");

    await ask("give Nova and Courier the packing skill", [{ action: "enable", skills: ["packing"], bots: ["Nova", "Courier"] }]);
    expect(await switches()).toEqual({ Lead: ["packing", "pdf"], Nova: ["packing"], Courier: ["changelog", "packing", "travel"] });
    await ask("turn it off for Courier", [{ action: "disable", skills: ["packing"], bots: ["Courier"] }]);
    expect((await switches()).Courier).toEqual(["changelog", "travel"]);
    await ask("everyone should have the travel skill", [{ action: "enable", skills: ["travel"], bots: ["everyone"] }]);
    expect(await switches()).toEqual({ Lead: ["packing", "pdf", "travel"], Nova: ["packing", "travel"], Courier: ["changelog", "travel"] });

    const [asks] = await ask("remove the changelog skill", [{ action: "remove", skills: ["changelog"] }]);
    expect(asks).toMatchObject({ error: true, text: expect.stringContaining("changelog is also on for Courier") });
    expect(await names(deviceA)).toContain("changelog");
    await ask("yes, remove it for them too", [{ action: "remove", skills: ["changelog"] }]);
    for (const server of [deviceA, deviceB]) await expect.poll(() => names(server), POLL).toEqual(["packing", "pdf", "travel"]);
    expect((await switches()).Courier).toEqual(["travel"]);
    await undoLast();
    for (const server of [deviceA, deviceB]) await expect.poll(async () => (await list(server)).filter((skill) => !skill.waiting).map((skill) => skill.name), POLL).toEqual(["changelog", "packing", "pdf", "travel"]);
    expect((await switches()).Courier).toEqual(["changelog", "travel"]);
    expect((await cards()).map((card) => card.skillsChange?.did ?? card.skillRequest?.action)).toEqual(["import", "import", "add", "update", "update", "enable", "disable", "enable", "remove"]);
  }, 240_000);

  it("with that Device off, names it and says nothing was changed", async () => {
    await deviceB.stop();
    try {
      const [refused] = await ask("take travel away from Courier", [{ action: "disable", skills: ["packing"], bots: ["Courier"] }]);
      expect(refused!.error).toBe(true);
      expect(refused!.text).toMatch(recentlyOfflineError("device-b", ". Courier runs there, so nothing was changed for it."));
    } finally {
      await deviceB.start();
    }
  }, 180_000);
});
