import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vite-plus/test";

import { launchVerificationServer, runControlTako, type VerificationServer } from "../../scripts/control-tako.ts";
import { removeTempDir } from "./testing/cleanup.ts";
import { agentsEnv } from "./testing/mounted-mcp.ts";

const SKILL = (name: string, description: string) => `---\nname: ${name}\ndescription: ${description}\n---\n\n# ${name}\n\nDo it plainly.\n`;
const OWN = "newsletter-format", EVERY_BOT = "house-style", OFFERED = "git-flow", PROJECT = "release-notes", PERSONS = "review-like-me";
const PERSONS_RULE = "Always write tests in the imperative.";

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

const skillFoldersOf = ({ argv, cwd }: { argv: string[]; cwd: string }) =>
  [cwd, ...argv.flatMap((arg, at) => (arg === "--add-dir" ? [argv[at + 1]!] : []))].map((folder) => join(folder, ".claude", "skills"));

async function claudeTurnSkills(bot: Bot) {
  writeFileSync(gate, "finish");
  await runControlTako(["send", "--bot", bot.id, "--task", bot.threadId, "--text", "Draft this week's issue", "--url", fixture.info.url]);
  await runControlTako(["wait", "--bot", bot.id, "--task", bot.threadId, "--timeout", "60", "--url", fixture.info.url]);
  const dump = JSON.parse(readFileSync(fixture.fixtureDumpPath, "utf8")) as { argv: string[]; cwd: string; settings?: { skillOverrides?: Record<string, string> } | null };
  return {
    given: (names: string[]) => names.filter((name) => skillFoldersOf(dump).some((folder) => existsSync(join(folder, name, "SKILL.md")))),
    off: Object.entries(dump.settings?.skillOverrides ?? {}).filter(([, state]) => state === "off").map(([name]) => name).sort(),
  };
}

async function openedThreadSkills(title: string) {
  let threadId = "";
  await whileChiefTurnHeldOpen("Fix the date picker.", async (_manage, token) => {
    ({ threadId } = await api("POST", "/api/internal/threads", { fromBotId: chief.id, fromThreadId: chief.threadId, title, message: `Do ${title}.`, skills: [OFFERED] }, 201, token));
  });
  type Dump = { argv: string[]; cwd: string; systemPrompt: string };
  const ofThread = () => readdirSync(gates).filter((name) => /^dump-\d+\.json$/u.test(name)).map((name) => JSON.parse(readFileSync(join(gates, name), "utf8")) as Dump).find((dump) => dump.cwd.includes(threadId));
  await expect.poll(ofThread, { timeout: 60_000 }).toBeDefined();
  const dump = ofThread()!, { systemPrompt } = dump, loads = skillFoldersOf(dump);
  await runControlTako(["wait", "--bot", chief.id, "--task", threadId, "--timeout", "60", "--url", fixture.info.url]);
  const names = [EVERY_BOT, OFFERED, PERSONS];
  return {
    told: names.filter((name) => systemPrompt.includes(`- ${name}: `)),
    loaded: names.filter((name) => loads.some((folder) => existsSync(join(folder, name, "SKILL.md")))),
    followsPerson: systemPrompt.includes(PERSONS_RULE),
  };
}

async function whileChiefTurnHeldOpen(ask: string, act: (manage: (body: unknown) => Promise<any>, token: string) => Promise<void>) {
  if (existsSync(gate)) unlinkSync(gate);
  if (existsSync(fixture.fixtureDumpPath)) unlinkSync(fixture.fixtureDumpPath);
  await runControlTako(["send", "--bot", chief.id, "--task", chief.threadId, "--text", ask, "--url", fixture.info.url]);
  await expect.poll(() => existsSync(fixture.fixtureDumpPath), { timeout: 15_000 }).toBe(true);
  const token = agentsEnv(JSON.parse(readFileSync(fixture.fixtureDumpPath, "utf8")).mcpConfig.mcpServers.agents).TAKO_COMMS_TOKEN as string;
  await act((body) => api("POST", "/api/internal/bot-skills", body, 200, token), token);
  writeFileSync(gate, "finish");
  await runControlTako(["wait", "--bot", chief.id, "--task", chief.threadId, "--timeout", "60", "--url", fixture.info.url]);
}

beforeAll(async () => {
  gates = mkdtempSync(join(tmpdir(), "tako-skill-switches-"));
  gate = join(gates, "finish");
  globalThis.fetch = (input, init = {}) => realFetch(input, { ...init, headers: { ...Object.fromEntries(new Headers(init.headers)), "x-tako-desktop-owner": owner } });
  fixture = await launchVerificationServer({ ...process.env, TAKO_TEST_DESKTOP_OWNER_TOKEN: owner, FAKE_CLAUDE_MODE: "slow", FAKE_CLAUDE_SLOW_FINISH_GATE: gate, FAKE_CLAUDE_DUMP_DIR: gates });

  plantInFixtureHome(`task-workspaces/.claude/skills/${PROJECT}/SKILL.md`, SKILL(PROJECT, "Writes release notes."));
  plantInFixtureHome(`.claude/skills/${PERSONS}/SKILL.md`, SKILL(PERSONS, "Reviews the way the person does."));
  plantInFixtureHome(".claude/CLAUDE.md", PERSONS_RULE);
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

    const listed = (await manage({ action: "list" })).text as string;
    for (const line of [`${EVERY_BOT} (on for every bot)`, `${OFFERED} (off)`, `${PROJECT} (on)`]) expect(listed).toContain(line);

    await manage({ action: "disable", bots: [writer!.id], skills: [PROJECT] });
    await manage({ action: "add", bots: [writer!.id], skillMd: SKILL(OWN, "Lays out the newsletter.") });
    expect((await manage({ action: "list" })).text).toContain(`${OWN} (on for Newsletter Writer)`);
  });

  const seen = await claudeTurnSkills(writer!);
  expect(seen.given([OWN, EVERY_BOT, OFFERED])).toEqual([OWN, EVERY_BOT]);
  expect(seen.off).toEqual([PROJECT]);
  const other = await claudeTurnSkills(untouched);
  expect(other.given([OWN, EVERY_BOT, OFFERED])).toEqual([EVERY_BOT]);
  expect(other.off).toEqual([]);

  await whileChiefTurnHeldOpen("Give Newsletter Writer my git skills.", async (manage) => {
    await manage({ action: "enable", bots: ["Newsletter Writer"], skills: [OFFERED] });
    expect((await manage({ action: "list" })).text).toContain(`${OFFERED} (on for Newsletter Writer)`);
  });
  const later = await claudeTurnSkills(writer!);
  expect(later.given([OWN, EVERY_BOT, OFFERED])).toEqual([OWN, EVERY_BOT, OFFERED]);
  expect(later.off).toEqual([PROJECT]);
}, 240_000);

it("the Skills list switches a skill of each kind off, and back on, for one bot only", async () => {
  const names = ["own-notes", EVERY_BOT, OFFERED], all = [...names, PROJECT];
  await api("POST", `/api/bots/${edited.id}/skill-template`, { name: "own-notes", description: "Takes notes.", source: "e2e", text: SKILL("own-notes", "Takes notes."), enabled: true }, 201);
  await api("PATCH", `/api/bots/${edited.id}/skills/${OFFERED}`, { enabled: true });
  expect((await claudeTurnSkills(edited)).given(names)).toEqual(names);

  for (const name of all) await api("PATCH", `/api/bots/${edited.id}/skills/${name}`, { enabled: false });
  const listed = (await api("GET", `/api/bots/${edited.id}/skills`)).skills as Array<{ name: string; enabled: boolean }>;
  expect(listed.filter((skill) => all.includes(skill.name) && skill.enabled)).toEqual([]);
  const off = await claudeTurnSkills(edited);
  expect(off.given(names)).toEqual([]);
  expect(off.off).toEqual([PROJECT]);
  const other = await claudeTurnSkills(untouched);
  expect(other.given(names)).toEqual([EVERY_BOT]);
  expect(other.off).toEqual([]);

  for (const name of all) await api("PATCH", `/api/bots/${edited.id}/skills/${name}`, { enabled: true });
  const on = await claudeTurnSkills(edited);
  expect(on.given(names)).toEqual(names);
  expect(on.off).toEqual([]);
}, 240_000);

it("a thread the bot opens has the engine's own skills and those named for it, or the bot's own once that is chosen", async () => {
  expect(await openedThreadSkills("Date picker")).toEqual({ told: [OFFERED], loaded: [PERSONS], followsPerson: true });
  await api("PATCH", `/api/bots/${chief.id}`, { threadsUse: "bot" });
  expect(await openedThreadSkills("Time picker")).toEqual({ told: [OFFERED], loaded: [EVERY_BOT], followsPerson: true });
  await api("PATCH", `/api/bots/${chief.id}`, { threadsUse: "engine" });
  expect(await openedThreadSkills("Colour picker")).toEqual({ told: [OFFERED], loaded: [PERSONS], followsPerson: true });
  await api("PATCH", `/api/bots/${chief.id}`, { threadsUse: "everything" }, 400);
}, 240_000);
