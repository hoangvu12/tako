import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vite-plus/test";

import { launchVerificationServer, runControlTako, type VerificationServer } from "../../scripts/control-tako.ts";
import { removeTempDir } from "./testing/cleanup.ts";
import { agentsEnv, connectMcp } from "./testing/mounted-mcp.ts";

const SKILL = (name: string, description: string) => `---\nname: ${name}\ndescription: ${description}\n---\n\n# ${name}\n\nDo it plainly.\n`;
const OWN = "newsletter-format", HOUSE = "house-style", OFFERED = "git-flow", PROJECT = "release-notes", PERSONS = "review-like-me";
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

const giveOwn = (bot: Bot, name: string, description: string) => api("POST", `/api/bots/${bot.id}/skill-template`, { text: SKILL(name, description) }, 201);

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
  const names = [HOUSE, OFFERED, PERSONS];
  return {
    told: names.filter((name) => systemPrompt.includes(`- ${name}: `)),
    loaded: names.filter((name) => loads.some((folder) => existsSync(join(folder, name, "SKILL.md")))),
    followsPerson: systemPrompt.includes(PERSONS_RULE),
  };
}

async function whileChiefTurnHeldOpen(ask: string, act: (manage: (body: unknown) => Promise<any>, token: string, agents: unknown) => Promise<void>) {
  if (existsSync(gate)) unlinkSync(gate);
  if (existsSync(fixture.fixtureDumpPath)) unlinkSync(fixture.fixtureDumpPath);
  await runControlTako(["send", "--bot", chief.id, "--task", chief.threadId, "--text", ask, "--url", fixture.info.url]);
  await expect.poll(() => existsSync(fixture.fixtureDumpPath), { timeout: 15_000 }).toBe(true);
  const { agents } = JSON.parse(readFileSync(fixture.fixtureDumpPath, "utf8")).mcpConfig.mcpServers, token = agentsEnv(agents).TAKO_COMMS_TOKEN as string;
  await act((body) => api("POST", "/api/internal/bot-skills", body, 200, token), token, agents);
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

  const claude = (await api("GET", "/api/instances")).instances.find((item: any) => item.instanceId === "claude");
  const make = async (name: string) => (await api("POST", "/api/bots", { name, modelSelection: { instanceId: "claude", model: claude.models.default } }, 201)).bot as Bot;
  chief = await make("Chief");
  await api("PATCH", `/api/bots/${chief.id}`, { chiefOfStaff: true });
  await giveOwn(chief, HOUSE, "Writes in the house style.");
  await giveOwn(chief, OFFERED, "Branches, commits and merges with git.");
  await api("PATCH", `/api/bots/${chief.id}/skills/${OFFERED}`, { enabled: false });
  untouched = await make("Untouched");
  edited = await make("Edited");
}, 120_000);

afterAll(async () => {
  globalThis.fetch = realFetch;
  await fixture?.close();
  if (gates) await removeTempDir(gates);
});

it("on the person's ask the Chief makes a bot with only the MCP servers it names, and gives it skills of its own", async () => {
  let writer: Bot | undefined;
  await whileChiefTurnHeldOpen("Make me a bot that writes the weekly newsletter.", async (manage, token) => {
    const created = await api("POST", "/api/internal/create-bot", {
      fromBotId: chief.id, fromThreadId: chief.threadId, name: "Newsletter Writer", role: "Writes the weekly newsletter",
      instructions: "Write the weekly newsletter.", greet: false, mcpServers: ["notes"],
    }, 201, token);
    writer = (await api("GET", "/api/bots")).bots.find((bot: Bot) => bot.id === created.id);
    expect(writer!.mcpServers).toEqual(["notes"]);

    const listed = (await manage({ action: "list" })).text as string;
    for (const line of [`${HOUSE} (on)`, `${OFFERED} (off)`, `${PROJECT} (on; from its project's folder)`]) expect(listed).toContain(line);

    await manage({ action: "disable", bots: [writer!.id], skills: [PROJECT] });
    await manage({ action: "add", bots: [writer!.id], skillMd: SKILL(OWN, "Lays out the newsletter.") });
    await manage({ action: "enable", bots: [writer!.id], skills: [HOUSE] });
  });

  const seen = await claudeTurnSkills(writer!);
  expect(seen.given([OWN, HOUSE, OFFERED, PERSONS])).toEqual([OWN, HOUSE, PERSONS]);
  expect(seen.off).toEqual([PROJECT]);
  const other = await claudeTurnSkills(untouched);
  expect(other.given([OWN, HOUSE, OFFERED, PERSONS])).toEqual([PERSONS]);
  expect(other.off).toEqual([]);
}, 240_000);

it("the Skills page switches a skill of the bot's own and one from its folder off, and back on, for one bot only", async () => {
  await giveOwn(edited, "own-notes", "Takes notes.");
  for (const enabled of [true, false, true]) {
    for (const name of ["own-notes", PROJECT]) await api("PATCH", `/api/bots/${edited.id}/skills/${name}`, { enabled });
    const { given, off } = await claudeTurnSkills(edited);
    expect([given(["own-notes"]), off]).toEqual(enabled ? [["own-notes"], []] : [[], [PROJECT]]);
  }
  expect((await claudeTurnSkills(untouched)).off).toEqual([]);
}, 240_000);

it("the AI app's skills reach a bot's next message as they are then, until its switch goes off, by the person or by the bot when asked", async () => {
  const later = "came-in-later", given = async () => (await claudeTurnSkills(chief)).given([HOUSE, PERSONS, later]);
  expect(await given()).toEqual([HOUSE, PERSONS]);
  plantInFixtureHome(`.claude/skills/${later}/SKILL.md`, SKILL(later, "Came in while the app ran."));
  expect(await given()).toEqual([HOUSE, PERSONS, later]);
  await api("PATCH", `/api/bots/${chief.id}`, { engineSkills: false });
  expect(await given()).toEqual([HOUSE]);

  const cards = async () => ((await api("GET", `/api/threads/${chief.threadId}/messages?limit=100`)).messages as any[]).flatMap(({ card }) => (card ? [card] : []));
  const byTheBot = async (ask: string, engineSkills: boolean) => whileChiefTurnHeldOpen(ask, async (_manage, _token, agents) => {
    const connection = connectMcp(agents as Parameters<typeof connectMcp>[0]);
    try {
      const change = connection.request("tools/call", { name: "tako_action", arguments: { action: "bot.set-engine-skills", input: { id: chief.id, engineSkills } } });
      await expect.poll(async () => (await cards()).at(-1)?.settingsChange?.rows, { timeout: 15_000 }).toEqual([expect.objectContaining({ to: engineSkills })]);
      const card = (await cards()).at(-1);
      if (!card.answered) await api("POST", `/api/threads/${chief.threadId}/respond`, { requestId: card.requestId, behavior: "allow" });
      expect((await change).result!.isError).not.toBe(true);
    } finally { await connection.close(); }
  });
  await byTheBot("Use my Claude skills again.", true);
  expect(await given()).toEqual([HOUSE, PERSONS, later]);
  await byTheBot("Stop using my Claude skills.", false);
  expect(await given()).toEqual([HOUSE]);
  await api("PATCH", `/api/bots/${chief.id}`, { engineSkills: true });
}, 240_000);

it("a thread the bot opens has the engine's own skills and those named for it, or the bot's own once that is chosen", async () => {
  expect(await openedThreadSkills("Date picker")).toEqual({ told: [OFFERED], loaded: [PERSONS], followsPerson: true });
  await api("PATCH", `/api/bots/${chief.id}`, { threadsUse: "bot" });
  expect(await openedThreadSkills("Time picker")).toEqual({ told: [OFFERED], loaded: [HOUSE], followsPerson: true });
  await api("PATCH", `/api/bots/${chief.id}`, { threadsUse: "engine" });
  expect(await openedThreadSkills("Colour picker")).toEqual({ told: [OFFERED], loaded: [PERSONS], followsPerson: true });
  await api("PATCH", `/api/bots/${chief.id}`, { threadsUse: "everything" }, 400);
}, 240_000);
