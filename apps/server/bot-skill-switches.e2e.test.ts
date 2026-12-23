import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vite-plus/test";

import { launchVerificationServer, runControlDusk, type VerificationServer } from "../../scripts/control-dusk.ts";
import { removeTempDir } from "./testing/cleanup.ts";
import { agentsEnv } from "./testing/mounted-mcp.ts";

const SKILL = (name: string, description: string) => `---\nname: ${name}\ndescription: ${description}\n---\n\n# ${name}\n\nDo it plainly.\n`;
const OWN = "newsletter-format", EVERY_BOT = "house-style", OFFERED = "git-flow", PROJECT = "release-notes";

type Bot = { id: string; threadId: string; name: string; mcpServers?: string[] };
let fixture: VerificationServer;
let gates: string;
let gate: string;
let chief: Bot, untouched: Bot, edited: Bot;
const owner = randomBytes(32).toString("base64url");
const realFetch = globalThis.fetch;

async function api(method: string, path: string, body?: unknown, expected = 200, token?: string) {
  const response = await fetch(fixture.info.url + path, { method,
    headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : { origin: fixture.info.url }) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const result = await response.json() as any;
  expect(response.status, `${method} ${path}: ${JSON.stringify(result)}`).toBe(expected);
  return result;
}

function plantInFixtureHome(path: string, text: string) {
  const full = join(fixture.info.dataDir, ...path.split("/"));
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, text);
}

async function claudeTurnSkills(bot: Bot) {
  writeFileSync(gate, "finish");
  await runControlDusk(["send", "--bot", bot.id, "--task", bot.threadId, "--text", "Draft this week's issue", "--url", fixture.info.url]);
  await runControlDusk(["wait", "--bot", bot.id, "--task", bot.threadId, "--timeout", "60", "--url", fixture.info.url]);
  const dump = JSON.parse(readFileSync(fixture.fixtureDumpPath, "utf8")) as { systemPrompt?: string; settings?: { skillOverrides?: Record<string, string> } | null };
  return {
    told: (names: string[]) => names.filter((name) => (dump.systemPrompt ?? "").includes(`- ${name}: `)),
    off: Object.entries(dump.settings?.skillOverrides ?? {}).filter(([, state]) => state === "off").map(([name]) => name).sort(),
  };
}

async function whileChiefTurnHeldOpen(ask: string, act: (manage: (body: unknown) => Promise<any>, token: string) => Promise<void>) {
  if (existsSync(gate)) unlinkSync(gate);
  if (existsSync(fixture.fixtureDumpPath)) unlinkSync(fixture.fixtureDumpPath);
  await runControlDusk(["send", "--bot", chief.id, "--task", chief.threadId, "--text", ask, "--url", fixture.info.url]);
  await expect.poll(() => existsSync(fixture.fixtureDumpPath), { timeout: 15_000 }).toBe(true);
  const token = agentsEnv(JSON.parse(readFileSync(fixture.fixtureDumpPath, "utf8")).mcpConfig.mcpServers.agents).DUSK_COMMS_TOKEN as string;
  await act((body) => api("POST", "/api/internal/bot-skills", body, 200, token), token);
  writeFileSync(gate, "finish");
  await runControlDusk(["wait", "--bot", chief.id, "--task", chief.threadId, "--timeout", "60", "--url", fixture.info.url]);
}

beforeAll(async () => {
  gates = mkdtempSync(join(tmpdir(), "dusk-skill-switches-"));
  gate = join(gates, "finish");
  globalThis.fetch = (input, init = {}) => realFetch(input, { ...init, headers: { ...Object.fromEntries(new Headers(init.headers)), "x-dusk-desktop-owner": owner } });
  fixture = await launchVerificationServer({ ...process.env, DUSK_TEST_DESKTOP_OWNER_TOKEN: owner, FAKE_CLAUDE_MODE: "slow", FAKE_CLAUDE_SLOW_FINISH_GATE: gate });

  plantInFixtureHome(`task-workspaces/.claude/skills/${PROJECT}/SKILL.md`, SKILL(PROJECT, "Writes release notes."));
  await api("POST", "/api/app-skills", { text: SKILL(OFFERED, "Branches, commits and merges with git.") }, 201);
  const { skills: [house] } = await api("POST", "/api/app-skills", { text: SKILL(EVERY_BOT, "Writes in the house style.") }, 201);
  await api("PATCH", `/api/app-skills/${house.id}`, { everyBot: true });

  const claude = (await api("GET", "/api/instances")).instances.find((item: any) => item.instanceId === "claude");
  const make = async (name: string) => (await api("POST", "/api/bots", { name, modelSelection: { instanceId: "claude", model: claude.models.default } }, 201)).bot as Bot;
  chief = await make("Chief");
  await api("PATCH", `/api/bots/${chief.id}`, { chiefOfStaff: true });
  untouched = await make("Untouched");
  edited = await make("Edited");
}, 120_000);

afterAll(async () => {
  globalThis.fetch = realFetch;
  await fixture?.close();
  if (gates) await removeTempDir(gates);
});

it("on the person's ask the Chief makes a bot that starts with the skills every bot has and only the MCP servers it names, and switches on what its role needs", async () => {
  let writer: Bot | undefined;
  await whileChiefTurnHeldOpen("Make me a bot that writes the weekly newsletter.", async (manage, token) => {
    const created = await api("POST", "/api/internal/create-bot", {
      fromBotId: chief.id, fromThreadId: chief.threadId, name: "Newsletter Writer", role: "Writes the weekly newsletter",
      instructions: "Write the weekly newsletter.", greet: false, mcpServers: ["notes"],
    }, 201, token);
    writer = (await api("GET", "/api/bots")).bots.find((bot: Bot) => bot.id === created.id);
    expect(writer!.mcpServers).toEqual(["notes"]);

    const listed = (await manage({ action: "list", forBotId: writer!.id })).text as string;
    for (const name of [EVERY_BOT, PROJECT]) expect(listed).toContain(`${name} (on`);
    expect(listed).toContain(`${OFFERED} (off`);

    await manage({ action: "disable", forBotId: writer!.id, name: PROJECT });
    await manage({ action: "install", forBotId: writer!.id, skillMd: SKILL(OWN, "Lays out the newsletter.") });
    const after = (await manage({ action: "list", forBotId: writer!.id })).text as string;
    for (const name of [OFFERED, PROJECT]) expect(after).toContain(`${name} (off`);
    for (const name of [EVERY_BOT, OWN]) expect(after).toContain(`${name} (on`);
  });

  const seen = await claudeTurnSkills(writer!);
  expect(seen.told([OWN, EVERY_BOT, OFFERED])).toEqual([OWN, EVERY_BOT]);
  expect(seen.off).toEqual([PROJECT]);
  const other = await claudeTurnSkills(untouched);
  expect(other.told([OWN, EVERY_BOT, OFFERED])).toEqual([EVERY_BOT]);
  expect(other.off).toEqual([]);

  await whileChiefTurnHeldOpen("Give Newsletter Writer my git skills.", async (manage) => {
    await manage({ action: "enable", forBotId: "Newsletter Writer", name: OFFERED });
    expect((await manage({ action: "list", forBotId: writer!.id })).text).toContain(`${OFFERED} (on`);
  });
  const later = await claudeTurnSkills(writer!);
  expect(later.told([OWN, EVERY_BOT, OFFERED])).toEqual([OWN, EVERY_BOT, OFFERED]);
  expect(later.off).toEqual([PROJECT]);
}, 240_000);

it("the Skills list switches a skill of each kind off, and back on, for one bot only", async () => {
  const names = ["own-notes", EVERY_BOT, OFFERED], all = [...names, PROJECT];
  await api("POST", `/api/bots/${edited.id}/skill-template`, { name: "own-notes", description: "Takes notes.", source: "e2e", text: SKILL("own-notes", "Takes notes."), enabled: true }, 201);
  await api("PATCH", `/api/bots/${edited.id}/skills/${OFFERED}`, { enabled: true });
  expect((await claudeTurnSkills(edited)).told(names)).toEqual(names);

  for (const name of all) await api("PATCH", `/api/bots/${edited.id}/skills/${name}`, { enabled: false });
  const listed = (await api("GET", `/api/bots/${edited.id}/skills`)).skills as Array<{ name: string; enabled: boolean }>;
  expect(listed.filter((skill) => all.includes(skill.name) && skill.enabled)).toEqual([]);
  const off = await claudeTurnSkills(edited);
  expect(off.told(names)).toEqual([]);
  expect(off.off).toEqual([PROJECT]);
  const other = await claudeTurnSkills(untouched);
  expect(other.told(names)).toEqual([EVERY_BOT]);
  expect(other.off).toEqual([]);

  for (const name of all) await api("PATCH", `/api/bots/${edited.id}/skills/${name}`, { enabled: true });
  const on = await claudeTurnSkills(edited);
  expect(on.told(names)).toEqual(names);
  expect(on.off).toEqual([]);
}, 240_000);
