import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vite-plus/test";

import { MASCOT_INK } from "../../../packages/shared/bot-colors.ts";
import type { ComputerStop } from "../../../packages/shared/computer-use.ts";
import type { WireBot, WireMessage } from "../../../packages/shared/wire.ts";
import { COMPUTER_PURCHASE_REFUSAL } from "../purchase-gate.ts";
import { removeTempDir } from "../testing/cleanup.ts";
import { startFakeOpenAIProvider, sseText } from "../testing/fake-openai-provider.ts";
import { launchDumps } from "../testing/launch-dumps.ts";
import { launchLinkedServers, type LinkedServer, type LinkedServers } from "../testing/linked-servers.ts";
import { askMountedComputer } from "../testing/mounted-computer.ts";
import { agentsEnv, connectMcp } from "../testing/mounted-mcp.ts";
import { soon } from "../testing/scripted-bots.ts";
import { openSse } from "../testing/sse.ts";
import { YOUR_COMPUTER_TOOL } from "../../../packages/shared/your-computer.ts";
import { answerYourComputer, openYourComputerCard, signInAsPerson } from "../testing/your-computer.ts";

const TESTING = join(dirname(fileURLToPath(import.meta.url)), "..", "testing");
const CLICK = { name: "desktop_act", arguments: { command: "click", ref_id: "@s1:e1" } };
const WAIT = { name: "desktop_observe", arguments: { command: "wait" } };
const SYSTEM = { win32: "Windows", darwin: "macOS", linux: "Linux" }[process.platform as string];
const CONTINUED = "The person let you use a computer";
const STILL_ASKING = "The person hasn't answered yet whether you may use this computer, so nothing ran. The question is in front of them. Call again to keep waiting.";
const homeOutsideBefore = process.env.TAKO_VERIFY_HOME_OUTSIDE;

let scratch: string;
let linked: LinkedServers;
let home: LinkedServer;
let desk: LinkedServer;

type Headers = Record<string, string>;
async function api(server: LinkedServer, method: string, path: string, body?: unknown, headers: Headers = {}): Promise<{ status: number; body: any }> {
  const response = await fetch(`${server.url}/api/${path}`, { method, headers: { "content-type": "application/json", ...headers }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  return { status: response.status, body: await response.json() };
}

const lines = (file: string): any[] => (existsSync(file) ? readFileSync(file, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line)) : []);
const agentDesktop = (server: LinkedServer, file: string) => join(`${server.dataDir}-home`, ".agent-desktop", file);
const askedFile = (server: LinkedServer) => agentDesktop(server, "asked.jsonl");
const app = (server: LinkedServer, file: string) => join(server.dataDir, "stand-in-app", file);
const asked = (server: LinkedServer) => lines(askedFile(server));
const tools = (server: LinkedServer) => asked(server).map(({ tool, cancelled }) => tool ?? `cancelled ${cancelled}`);
const shown = (server: LinkedServer) => lines(app(server, "told.jsonl")).filter((told) => !told.state);
const keptSessions = (server: LinkedServer) => readdirSync(agentDesktop(server, "sessions"));
const stopBots = (server: LinkedServer, why: ComputerStop) => writeFileSync(app(server, "stop"), why);

type Bot = Pick<WireBot, "id" | "name" | "color" | "threadId">;
type Computer = Parameters<typeof askMountedComputer>[0];

async function botHere(name: string): Promise<Bot> {
  const { bot } = (await api(home, "POST", "bots", { name, greeting: false })).body;
  expect((await api(home, "PATCH", `bots/${bot.id}/tasks/${bot.threadId}`, { surface: "local" })).status).toBe(200);
  return bot;
}
async function botOn(device: LinkedServer, name: string): Promise<Bot> {
  const bot = await botHere(name);
  const choices = join(home.dataDir, "thread-computers.json");
  writeFileSync(choices, JSON.stringify({ ...(existsSync(choices) ? JSON.parse(readFileSync(choices, "utf8")) : {}), [`${bot.id} ${bot.threadId}`]: device.id }));
  return bot;
}
async function mountedOn(text: string): Promise<Record<string, any>> {
  const mounted = () => launchDumps(scratch).find((dump) => JSON.stringify(dump.prompt).includes(text) && dump.mcpConfig?.mcpServers.agents)?.mcpConfig!.mcpServers;
  await soon(() => Boolean(mounted())).toEqual(true);
  return mounted()!;
}
async function mountedFor(bot: Bot, text: string): Promise<Record<string, any>> {
  expect((await api(home, "POST", `bots/${bot.id}/messages`, { threadId: bot.threadId, text })).status).toBe(202);
  return mountedOn(text);
}
async function threadOnDesk(bot: Bot, message: string): Promise<{ mounted: Record<string, any>; end(): Promise<void> }> {
  const { status, body } = await api(home, "POST", `bots/${bot.id}/device-threads`, { device: desk.id, threadId: bot.threadId, message }, await signInAsPerson(home.url));
  expect(status, JSON.stringify(body)).toBe(201);
  const mounted = await mountedOn(message);
  const { TAKO_BOT_ID } = agentsEnv(mounted.agents);
  return { mounted, end: async () => { expect((await api(desk, "POST", `bots/${TAKO_BOT_ID}/interrupt`, { threadId: body.threadId })).status).toBeLessThan(300); } };
}
const choose = (server: LinkedServer, mounted: Record<string, any>, name: string) => api(server, "POST", "internal/computer/choice", { name }, { authorization: `Bearer ${agentsEnv(mounted.agents).TAKO_COMMS_TOKEN}` });
const alwaysAllow = async (bot: Bot, ...servers: LinkedServer[]) => {
  for (const { id } of servers) expect((await api(home, "PUT", `computer-use/${id}/bots/${bot.id}`, { may: "always" }, await signInAsPerson(home.url))).status).toBe(200);
};
const turn = async (bot: Bot, text: string): Promise<Computer> => (await mountedFor(bot, text)).computer;
async function endTurn(bot: Bot): Promise<void> {
  expect((await api(home, "POST", `bots/${bot.id}/interrupt`, { threadId: bot.threadId })).status).toBeLessThan(300);
  await soon(() => isBusy(bot)).toEqual(false);
}
async function call(computer: Computer, tool: { name: string; arguments: object }): Promise<{ text: string; failed: boolean }> {
  const { result, error } = await askMountedComputer(computer, "tools/call", tool);
  if (!result) throw new Error(error);
  return { text: result.content[0].text, failed: result.isError === true };
}
const done = { text: '{"ok":true,"data":{}}', failed: false };
const refused = (text: string) => ({ text, failed: true });
const troubles = async (bot: Bot) => (await threadOf(bot)).flatMap(({ event }) => event?.kind === "computer" ? [event] : []);
const threadOf = async (bot: Bot): Promise<WireMessage[]> => (await api(home, "GET", `threads/${bot.threadId}/messages?limit=50`)).body.messages;
const pick = (computer?: string) => ({ name: "select_computer", server: "agents", input: computer === undefined ? {} : { computer } });
const click = { name: CLICK.name, server: "computer", input: CLICK.arguments };
const action = (id: string, input: object) => ({ name: "tako_action", server: "agents", input: { action: id, input } });
const useComputer = (bot: Bot, computer: string | null) => action("bot.set-computer", { id: bot.id, computer });
const runOn = (device: string, command: string) => ({ name: "run_command", server: "agents", input: { device, command } });
const answerOf = (text: string) => JSON.parse(text.split("\n")[0]!);
const setComputer = async (bot: Bot, computer: string | null) => api(home, "PATCH", `bots/${bot.id}`, { computer }, await signInAsPerson(home.url));
const clicks = (server: LinkedServer) => tools(server).filter((tool) => tool === "desktop_click").length;
const isBusy = async (bot: Bot) => ((await api(home, "GET", "bots?messages=0")).body.bots as WireBot[]).find((one) => one.id === bot.id)!.tasks!.find((task) => task.threadId === bot.threadId)!.busy ?? false;
const settingOf = async (bot: Bot) => ((await api(home, "GET", "bots?messages=0")).body.bots as WireBot[]).find((one) => one.id === bot.id)!.computer;
async function answerSettings(bot: Bot, behavior: "allow" | "deny"): Promise<void> {
  const open = async () => (await threadOf(bot)).find(({ card }) => card?.settingsChange && !card.answered)?.card;
  await soon(async () => Boolean(await open())).toEqual(true);
  expect((await api(home, "POST", `threads/${bot.threadId}/respond`, { requestId: (await open())!.requestId, behavior }, await signInAsPerson(home.url))).status).toBe(200);
}
async function allowStep(bot: Bot): Promise<void> {
  const open = async () => (await threadOf(bot)).find(({ card }) => card?.requestId && card.tool !== YOUR_COMPUTER_TOOL && !card.settingsChange && !card.answered)?.card;
  await soon(async () => Boolean(await open())).toEqual(true);
  expect((await api(home, "POST", `threads/${bot.threadId}/respond`, { requestId: (await open())!.requestId, behavior: "allow" }, await signInAsPerson(home.url))).status).toBe(200);
}
async function scriptedBot(name: string): Promise<Bot> {
  const { bot } = (await api(home, "POST", "bots", { name, greeting: false })).body;
  expect((await api(home, "PATCH", `bots/${bot.id}`, { modelSelection: { instanceId: "scripted", model: "claude-sonnet-5" } })).status).toBe(200);
  return bot;
}
async function askToCall(bot: Bot, calls: object[]): Promise<void> {
  writeFileSync(join(scratch, "calls.json"), JSON.stringify(calls));
  rmSync(join(scratch, "results.jsonl"), { force: true });
  expect((await api(home, "POST", `bots/${bot.id}/messages`, { threadId: bot.threadId, text: "Press the button on my desktop" })).status).toBe(202);
}
const answers = () => lines(join(scratch, "results.jsonl")).map(({ ok, content }) => ({ text: content[0].text, failed: !ok }));
const using = async (bot: Bot) => (await api(home, "GET", `bots/${bot.id}/computer-use?threadId=${bot.threadId}`)).body.using;

beforeAll(async () => {
  scratch = mkdtempSync(join(tmpdir(), "tako-your-devices-"));
  process.env.TAKO_VERIFY_HOME_OUTSIDE = "1";
  const sshTools = dirname(execFileSync(process.platform === "win32" ? "where" : "which", ["ssh-keygen"], { encoding: "utf8" }).split(/\r?\n/)[0]!);
  linked = await launchLinkedServers(["server-a", "desktop-d"], {
    pathFirst: sshTools,
    env: { TAKO_SELF_HOSTED: "1", TAKO_TEST_DESKTOP_COMPUTER_USE: "1", TAKO_AGENT_DESKTOP_PATH: join(TESTING, "fake-agent-desktop.ts") },
    instances: { claude: {
      driver: "claudeAgent", displayName: "Fixture", config: { cli: join(TESTING, "fake-claude-cli.ts") },
      environment: { FAKE_CLAUDE_MODE: "slow", FAKE_CLAUDE_DUMP_DIR: scratch, FAKE_CLAUDE_SLOW_FINISH_GATE: join(scratch, "finish") },
    }, scripted: {
      driver: "claudeAgent", displayName: "Scripted", config: { cli: join(TESTING, "fake-claude-cli.ts") },
      environment: { FAKE_CLAUDE_TOOL_CALLS_FILE: join(scratch, "calls.json"), FAKE_CLAUDE_TOOL_RESULTS: join(scratch, "results.jsonl") },
    } },
  });
  [home, desk] = linked.servers as [LinkedServer, LinkedServer];
  for (const server of linked.servers) mkdirSync(`${server.dataDir}-home`, { recursive: true });
}, 120_000);
afterAll(async () => {
  await linked?.close();
  if (homeOutsideBefore === undefined) delete process.env.TAKO_VERIFY_HOME_OUTSIDE;
  else process.env.TAKO_VERIFY_HOME_OUTSIDE = homeOutsideBefore;
  if (scratch) await removeTempDir(scratch);
}, 60_000);
const openSessions = () => {
  const used = tools(desk);
  return used.filter((tool) => tool === "desktop_session_start").length - used.filter((tool) => tool === "desktop_session_end").length;
};
beforeEach(async () => {
  expect((await api(home, "PATCH", "config", { permissions: { mode: "full" } })).status).toBe(200);
  await soon(openSessions).toEqual(0);
  for (const server of linked.servers) for (const file of [askedFile(server), app(server, "told.jsonl")]) rmSync(file, { force: true });
});

describe("a bot that chooses its computer", { timeout: 90_000 }, () => {
  it("sees the person's devices, picks one by name, and does the work there in the same turn once the person allowed it", async () => {
    const bot = await scriptedBot("Mia");
    await askToCall(bot, [click, pick(), pick("Desktop-D"), click]);
    await openYourComputerCard(home.url, bot.threadId);
    expect(answers()[0]).toEqual(refused('No computer is picked, so nothing ran. Pick one with select_computer first: "server-a", "desktop-d".'));
    const [listed, picked] = answers().slice(1).map(({ text }) => answerOf(text));
    const device = { kind: "device", system: SYSTEM, whose: "the person's own, with their apps, files and sign-ins", state: "on", permission: "Tako asks the person before your first action there" };
    expect(listed).toMatchObject({ computers: [{ ...device, name: "server-a" }, { ...device, name: "desktop-d" }], chosenComputer: null });
    expect(picked).toMatchObject({ status: "ready", computer: "desktop-d" });
    expect(answers()[2]!.text).toContain("Everything you do on screen happens on desktop-d");
    expect(asked(desk)).toEqual([]);

    await answerYourComputer(home.url, bot.threadId);
    await soon(() => answers()[3]).toEqual(done);
    await soon(() => tools(desk)).toEqual(["desktop_session_start", "desktop_click", "desktop_get", "desktop_session_end"]);
    await soon(() => isBusy(bot)).toEqual(false);
    expect([answers().length, tools(home)]).toEqual([4, []]);
  });

  it("goes on from one device to the next and back in one turn, asking once for each, and stays on the last one", async () => {
    const bot = await scriptedBot("Tui");
    await askToCall(bot, [pick("desktop-d"), click, pick("server-a"), click, pick("desktop-d"), click]);
    await answerYourComputer(home.url, bot.threadId);
    await soon(() => clicks(desk)).toEqual(1);
    await answerYourComputer(home.url, bot.threadId);
    await soon(() => answers().length).toEqual(6);
    expect([1, 3, 5].map((at) => answers()[at])).toEqual([done, done, done]);
    expect([clicks(desk), clicks(home)]).toEqual([2, 1]);

    await soon(() => isBusy(bot)).toEqual(false);
    await askToCall(bot, [click]);
    await soon(answers).toEqual([done]);
    expect([clicks(desk), clicks(home)]).toEqual([3, 1]);
  });

  it("asks for a sign-in on the computer it picked during the turn, by that computer's name", async () => {
    const bot = await scriptedBot("Ivo");
    await alwaysAllow(bot, desk);
    await askToCall(bot, [pick("desktop-d"), click, { name: "request_sign_in", server: "agents", input: { site: "https://example.com/login", reason: "The invoices are behind it." } }]);
    await soon(async () => (await threadOf(bot)).find(({ kind }) => kind === "signin")?.signIn)
      .toEqual(expect.objectContaining({ site: "example.com", place: "local", computer: { deviceId: desk.id, name: "desktop-d" } }));
    await soon(() => isBusy(bot)).toEqual(false);
  });

  it("can't pick one the person keeps from it, or one nobody has", async () => {
    const kept = await scriptedBot("Noa");
    expect((await api(home, "PUT", `computer-use/${desk.id}/bots/${kept.id}`, { may: "never" }, await signInAsPerson(home.url))).status).toBe(200);
    await askToCall(kept, [pick("desktop-d"), pick("Attic"), click]);
    await soon(answers).toEqual([
      refused("The person doesn't let you use desktop-d, so nothing ran."),
      refused("No computer has that name. The person's computers: server-a, desktop-d."),
      refused('No computer is picked, so nothing ran. Pick one with select_computer first: "server-a", "desktop-d".'),
    ]);
    expect(clicks(desk)).toBe(0);
  });

  it("gets none when it may use no computer", async () => {
    const { bot } = (await api(home, "POST", "bots", { name: "Oz", greeting: false })).body;
    expect((await setComputer(bot, "off")).status).toBe(200);
    const { TAKO_COMMS_TOKEN } = agentsEnv((await mountedFor(bot, "Press the button anyway")).agents);
    const headers = { authorization: `Bearer ${TAKO_COMMS_TOKEN}` };
    expect((await api(home, "GET", "internal/computer/choice", undefined, headers)).body).toEqual({ computers: [], chosen: null });
    expect(await api(home, "POST", "internal/computer/choice", { name: "desktop-d" }, headers))
      .toEqual({ status: 403, body: { error: expect.stringContaining('"Use computer" setting is Off') } });
    await endTurn(bot);
  });

  it.each(["supervised", "full"])("asks for a computer when it has none, and goes on with the request once the person said yes (mode: %s)", async (mode) => {
    const bot = await scriptedBot(`Off ${mode}`);
    expect((await api(home, "PATCH", "config", { permissions: { mode } })).status).toBe(200);
    expect((await api(home, "PATCH", `bots/${bot.id}`, { computer: "off" })).status).toBe(200);
    await askToCall(bot, [{ ...useComputer(bot, null), unless: CONTINUED }, { ...pick("desktop-d"), for: CONTINUED }, { ...click, for: CONTINUED }]);
    await answerSettings(bot, "allow");
    if (mode === "supervised") await allowStep(bot);
    await answerYourComputer(home.url, bot.threadId);
    await soon(() => answers().length).toEqual(3);
    expect(answers()[0]).toEqual({ text: expect.stringContaining("End this turn now"), failed: false });
    expect(answers()[2]).toEqual(done);
    expect(await settingOf(bot)).toBeUndefined();
    expect((await threadOf(bot)).filter(({ role }) => role === "user")).toHaveLength(1);
  });

  it.each(["while the card is open", "right after the yes"])("goes on with the request when the person writes %s", async (when) => {
    const bot = await scriptedBot(`Writes ${when}`), nudge = "And hurry please";
    await setComputer(bot, "off");
    const work = [pick("desktop-d"), click];
    await askToCall(bot, [{ ...useComputer(bot, null), for: "Press the button", unless: CONTINUED },
      ...work.map((one) => ({ ...one, for: CONTINUED })), ...work.map((one) => ({ ...one, for: nudge, unless: CONTINUED }))]);
    const writes = async () => { expect((await api(home, "POST", `bots/${bot.id}/messages`, { threadId: bot.threadId, text: nudge })).status).toBe(202); };
    if (when === "while the card is open") {
      await soon(async () => (await threadOf(bot)).some(({ card }) => card?.settingsChange && !card.answered)).toEqual(true);
      await writes();
      await answerSettings(bot, "allow");
    } else {
      await answerSettings(bot, "allow");
      await writes();
    }
    await answerYourComputer(home.url, bot.threadId);
    await soon(() => clicks(desk)).toEqual(1);
    await soon(() => isBusy(bot)).toEqual(false);
  });

  it("ends the script it runs when it picks another computer", async () => {
    const bot = await botOn(desk, "Sol");
    await alwaysAllow(bot, desk, home);
    const mounted = await mountedFor(bot, "Go through both lists");
    const script = call(mounted.computer, { name: "run_script", arguments: { script: `
      await desktop("click", { ref_id: "@s1:e1" });
      try { await desktop("wait", {}); } catch {}
      await desktop("click", { ref_id: "@s1:e2" });` } });
    await soon(() => tools(desk).at(-1)).toEqual("desktop_wait");
    expect((await choose(home, mounted, "server-a")).body).toMatchObject({ status: "ready", computer: "server-a" });
    expect(await script).toMatchObject({ failed: true });
    expect([clicks(desk), clicks(home)]).toEqual([1, 0]);
    expect(await call(mounted.computer, CLICK)).toEqual(done);
    expect(clicks(home)).toBe(1);
    await endTurn(bot);
  });

  it.each(["supervised", "full"])("stays without a computer after a no, and its request goes on (mode: %s)", async (mode) => {
    const bot = await scriptedBot(`No ${mode}`);
    expect((await api(home, "PATCH", "config", { permissions: { mode } })).status).toBe(200);
    expect((await api(home, "PATCH", `bots/${bot.id}`, { computer: "off" })).status).toBe(200);
    await askToCall(bot, [useComputer(bot, null), pick("desktop-d")]);
    await answerSettings(bot, "deny");
    await soon(() => answers().length).toEqual(2);
    expect(answers().map(({ failed }) => failed)).toEqual([true, true]);
    await soon(() => isBusy(bot)).toEqual(false);
    expect([await settingOf(bot), answers().length, asked(desk)]).toEqual(["off", 2, []]);
  });
});

describe("a bot limited to one computer", { timeout: 90_000 }, () => {
  it("works there without a pick, and on no other", async () => {
    const bot = await scriptedBot("Uma");
    expect(await setComputer(bot, crypto.randomUUID())).toMatchObject({ status: 400 });
    expect((await setComputer(bot, desk.id)).status).toBe(200);
    await askToCall(bot, [click, pick("server-a"), click]);
    await answerYourComputer(home.url, bot.threadId);
    await soon(() => answers().length).toEqual(3);
    expect(answers()).toEqual([done, refused(expect.stringContaining("The person lets you use only desktop-d")), done]);
    expect([clicks(desk), clicks(home)]).toEqual([2, 0]);
  });

  it("waits for the person before it moves itself to another, with Full access too", async () => {
    const bot = await scriptedBot("Van");
    expect((await setComputer(bot, desk.id)).status).toBe(200);
    await askToCall(bot, [useComputer(bot, home.id)]);
    await answerSettings(bot, "deny");
    await soon(() => answers().length).toEqual(1);
    expect(await settingOf(bot)).toBe(desk.id);
  });

  it("is held to it from the next call on when the person sets it during a turn", async () => {
    const { bot } = (await api(home, "POST", "bots", { name: "Wes", greeting: false })).body;
    const mounted = await mountedFor(bot, "Press the button on one of my computers"), { computer } = mounted;
    await setComputer(bot, home.id);
    expect(await choose(home, mounted, "desktop-d")).toEqual({ status: 403, body: { error: expect.stringContaining("lets you use only server-a") } });
    expect(await choose(home, mounted, "server-a")).toMatchObject({ status: 200, body: { status: "ready", computer: "server-a" } });
    await setComputer(bot, desk.id);
    expect(await call(computer, CLICK)).toEqual(refused(expect.stringContaining("lets you use only desktop-d")));
    await setComputer(bot, "off");
    expect(await call(computer, CLICK)).toEqual(refused(expect.stringContaining('switched "Use computer" off')));
    expect([asked(home), asked(desk)]).toEqual([[], []]);
    await endTurn(bot);
  });

  it.each(["supervised", "full"])("gets onto no device the person's setting leaves out, and asks nothing for it (mode: %s)", async (mode) => {
    const bot = await scriptedBot(`Kept ${mode}`), message = "Look around over there", mark = join(scratch, `ran-${mode}`);
    expect((await api(home, "PATCH", "config", { permissions: { mode } })).status).toBe(200);
    const ways = [
      runOn("desktop-d", `echo reached > '${mark}'`),
      { name: "start_thread", server: "agents", input: { device: "desktop-d", title: "Look around", message } },
      action("device-thread.start", { id: bot.id, threadId: bot.threadId, device: "desktop-d", message }),
      action("device-move.start", { botId: bot.id, deviceId: desk.id }),
      action("bot.create-on-device", { onDevice: desk.id, name: "Stand-in" }),
      { ...action("bot.create", { name: "Stand-in" }), input: { action: "bot.create", input: { name: "Stand-in" }, device: "desktop-d" } },
    ];
    for (const [setting, why] of [
      ["off", 'The person switched "Use computer" off for you, so nothing ran.'],
      [home.id, "The person lets you use only server-a, so nothing ran. Pick it with select_computer and work there; for more, ask them with tako_action bot.set-computer."],
    ] as const) {
      await setComputer(bot, setting);
      await askToCall(bot, ways);
      await soon(() => answers()).toEqual(ways.map(() => refused(expect.stringContaining(why))));
      await soon(() => isBusy(bot)).toEqual(false);
    }
    expect(existsSync(mark)).toBe(false);
    expect((await threadOf(bot)).filter(({ card }) => card)).toEqual([]);
  });

  it("does not start its finished thread on such a device again", async () => {
    const bot = await scriptedBot("Tam");
    await askToCall(bot, [{ name: "start_thread", server: "agents", input: { device: "desktop-d", title: "Sort the photos", message: "Sort them there" }, for: "Press the button" }]);
    await soon(() => answers().length).toEqual(1);
    const threadId = /\[thread id: ([\w-]+)\]/.exec(answers()[0]!.text)![1]!;
    await soon(async () => (await threadOf(bot)).some(({ text }) => text?.startsWith("#Sort the photos on desktop-d finished"))).toEqual(true);
    await soon(() => isBusy(bot)).toEqual(false);

    await setComputer(bot, "off");
    await soon(async () => {
      await askToCall(bot, [{ name: "message_thread", server: "agents", input: { thread_id: threadId, message: "Sort the videos too" }, for: "Press the button" }]);
      await soon(() => answers().length).toEqual(1);
      await soon(() => isBusy(bot)).toEqual(false);
      return answers()[0];
    }).toEqual(refused(expect.stringContaining('#Sort the photos on desktop-d is not running, and this would start it again. The person switched "Use computer" off')));
  });

  it("starts a thread on such a device, or moves there, only when the person asks for it", async () => {
    const { bot } = (await api(home, "POST", "bots", { name: "Pia", greeting: false })).body;
    await setComputer(bot, "off");
    const start = (headers?: Headers) => api(home, "POST", `bots/${bot.id}/device-threads`, { device: desk.id, threadId: bot.threadId, message: "Sort the photos there" }, headers);
    const plan = (headers?: Headers) => api(home, "GET", `device-moves/${bot.id}/plan?deviceId=${desk.id}`, undefined, headers);
    const no = { status: 403, body: { error: expect.stringContaining('switched "Use computer" off') } };
    expect([await start(), await plan()]).toEqual([no, no]);
    const person = await signInAsPerson(home.url);
    expect([(await start(person)).status, (await plan(person)).status]).toEqual([201, 200]);
  });

  it("runs commands on the computer it lives on whatever the setting, and on the one it is limited to", async () => {
    const bot = await scriptedBot("Quinn");
    for (const [setting, device] of [["off", "server-a"], [desk.id, "desktop-d"]] as const) {
      await setComputer(bot, setting);
      await askToCall(bot, [runOn(device, "echo reached")]);
      await soon(() => answers()).toEqual([{ text: expect.stringMatching(new RegExp(`^Ran on ${device}: exit code 0[^]*reached`)), failed: false }]);
      await soon(() => isBusy(bot)).toEqual(false);
    }
  });

  it("has a shell on the computer it lives on, on an API model, only while it may use that computer", async () => {
    const provider = await startFakeOpenAIProvider(({ body }) => {
      const name = body.tools?.map((tool: any) => tool.function.name).find((tool: string) => tool.endsWith("use_tool"));
      if (!name || body.messages.at(-1).role === "tool") return { stream: sseText("Done.") };
      const call = { index: 0, id: "shell", type: "function", function: { name, arguments: JSON.stringify({ name: "run_command", arguments: { device: "server-a", command: "echo reached" } }) } };
      return { stream: [`data: ${JSON.stringify({ choices: [{ index: 0, delta: { tool_calls: [call] }, finish_reason: "tool_calls" }] })}\n\n`, "data: [DONE]\n\n"] };
    }, [{ id: "fixture-model" }]);
    try {
      const person = await signInAsPerson(home.url);
      expect((await api(home, "PATCH", "config", { openaiCompat: { key: "synthetic-fixture-key", url: `${provider.origin}/v1`, model: "fixture-model" } })).status).toBe(200);
      const shellOf = async (name: string, setting: string) => {
        const { bot } = (await api(home, "POST", "bots", { name, greeting: false, modelSelection: { instanceId: "openaiCompat", model: "fixture-model" } })).body;
        expect((await api(home, "PATCH", `bots/${bot.id}`, { computer: setting }, person)).status).toBe(200);
        const before = provider.requests.length;
        expect((await api(home, "POST", `bots/${bot.id}/messages`, { threadId: bot.threadId, text: "Check the disk" }, person)).status).toBe(202);
        const answered = () => provider.requests.slice(before).find(({ body }) => body.messages.at(-1).role === "tool")?.body;
        await soon(() => Boolean(answered())).toEqual(true);
        await soon(() => isBusy(bot)).toEqual(false);
        return { lent: answered()!.tools.some((tool: any) => tool.function.name === "shell_run_command"), said: JSON.stringify(answered()!.messages.at(-1).content) };
      };
      expect(await shellOf("Rae", home.id)).toEqual({ lent: true, said: expect.stringContaining("Ran on server-a: exit code 0") });
      expect(await shellOf("Sol", desk.id)).toEqual({ lent: false, said: expect.stringContaining("lets you use only desktop-d") });
    } finally {
      await provider.close();
    }
  });

  it("is held to it in a thread on another device, and to a limit set while that thread works", async () => {
    const { bot } = (await api(home, "POST", "bots", { name: "Ines", greeting: false })).body;
    await alwaysAllow(bot, desk, home);
    const free = await threadOnDesk(bot, "Work over there before the limit");
    expect((await choose(desk, free.mounted, "desktop-d")).status).toBe(200);
    expect(await call(free.mounted.computer, CLICK)).toEqual(done);

    await setComputer(bot, home.id);
    await soon(() => call(free.mounted.computer, CLICK)).toEqual(refused(expect.stringContaining("lets you use only server-a")));
    const before = clicks(desk), limited = await threadOnDesk(bot, "Work over there after the limit");
    expect(await choose(desk, limited.mounted, "desktop-d")).toEqual({ status: 403, body: { error: expect.stringContaining("lets you use only server-a") } });
    expect(await call(limited.mounted.computer, CLICK)).toEqual(done);
    expect([clicks(desk), clicks(home)]).toEqual([before, 1]);

    await setComputer(bot, "off");
    await soon(() => call(limited.mounted.computer, CLICK)).toEqual(refused(expect.stringContaining('switched "Use computer" off')));
    expect(clicks(desk)).toBe(before);
    for (const device of ["desktop-d", "server-a"]) {
      expect((await api(desk, "POST", "internal/run-command", { device, command: "echo reached" }, { authorization: `Bearer ${agentsEnv(limited.mounted.agents).TAKO_COMMS_TOKEN}` })).body)
        .toEqual({ text: expect.stringContaining("reached") });
    }
    await free.end();
    await limited.end();
  });

  it("is stopped where it works when the person takes that computer away", async () => {
    const bot = await botOn(desk, "Xia");
    const waiting = call(await turn(bot, "Wait for the export on my computer"), WAIT).catch(() => null);
    await answerYourComputer(home.url, bot.threadId);
    await soon(() => tools(desk).at(-1)).toEqual("desktop_wait");
    await setComputer(bot, home.id);
    await waiting;
    await soon(() => tools(desk).slice(-2)).toEqual(["cancelled desktop_wait", "desktop_session_end"]);
    await soon(() => isBusy(bot)).toEqual(false);
  });

  it("goes on with its request when it leaves a computer by itself", async () => {
    const bot = await scriptedBot("Yan");
    await askToCall(bot, [pick("desktop-d"), click, useComputer(bot, home.id), click, pick("server-a"), click]);
    await answerYourComputer(home.url, bot.threadId);
    await soon(() => answers().length).toEqual(5);
    await answerYourComputer(home.url, bot.threadId);
    await soon(() => answers().length).toEqual(6);
    expect([1, 3, 5].map((at) => answers()[at])).toEqual([done, refused(expect.stringContaining("lets you use only server-a")), done]);
  });
});

describe("a bot on a device that picks a computer of its own", { timeout: 90_000 }, () => {
  let studio: string;
  beforeAll(async () => {
    const secret = `-----BEGIN OPENSSH PRIVATE KEY-----\n${randomBytes(48).toString("base64")}\n-----END OPENSSH PRIVATE KEY-----`;
    const added = await api(home, "POST", "computers", { name: "Studio box", address: "tako@127.0.0.1:1", secret });
    expect(added.status, JSON.stringify(added.body)).toBe(201);
    studio = added.body.computer.id;
  });
  afterAll(async () => { await api(home, "DELETE", `computers/${studio}`); });

  it("moves there in the same turn after the person said no, and the no still counts when it comes back", async () => {
    const bot = await scriptedBot("Rio");
    await askToCall(bot, [pick("desktop-d"), click, pick("Studio box"), click, pick("desktop-d"), click]);
    await answerYourComputer(home.url, bot.threadId, "deny");
    await soon(() => answers().length).toEqual(6);
    const no = refused("The person said no to using this computer, so nothing ran.");
    expect([answers()[1], answers()[5]]).toEqual([no, no]);
    expect(answerOf(answers()[2]!.text)).toMatchObject({ status: "ready", computer: "Studio box" });
    expect(answers()[3]).toEqual(refused(expect.stringContaining("Docker on Studio box can't be reached")));
    expect(asked(desk)).toEqual([]);
  });
});

describe("a bot on one of the person's devices", { timeout: 90_000 }, () => {
  it("works there once the person allowed it, shown by the app there, and leaves nothing behind", async () => {
    const bot = await botOn(desk, "Ada");
    const computer = await turn(bot, "Press the button on my computer");
    const { result } = await askMountedComputer(computer, "tools/list");
    expect(result.tools.map(({ name }: { name: string }) => name)).toEqual(["desktop_observe", "desktop_act", "run_script"]);

    const first = call(computer, CLICK);
    await openYourComputerCard(home.url, bot.threadId);
    expect([asked(desk), shown(desk)]).toEqual([[], []]);
    await answerYourComputer(home.url, bot.threadId);
    expect(await first).toEqual(done);
    expect(await call(computer, { name: "desktop_act", arguments: { command: "hover", ref_id: "@s1:e2" } })).toEqual(done);

    const color = MASCOT_INK[bot.color];
    expect(asked(desk)).toEqual([
      { tool: "desktop_session_start", arguments: { name: `tako-${desk.id}`, no_trace: true } },
      { tool: "desktop_click", arguments: { ref_id: "@s1:e1" } },
      { tool: "desktop_get", arguments: { ref_id: "@s1:e1", property: "bounds", timeout_ms: 500 } },
      { tool: "desktop_hover", arguments: { ref_id: "@s1:e2" } },
      { tool: "desktop_get", arguments: { ref_id: "@s1:e2", property: "bounds", timeout_ms: 500 } },
    ]);
    expect(asked(home)).toEqual([]);
    const begin = { call: expect.any(String), chat: bot.threadId, turn: expect.any(String), bot: { id: bot.id, name: "Ada", color }, real: false, targets: [] };
    const at = { call: expect.any(String), x: 120, y: 210 };
    expect(shown(desk)).toEqual([
      { begin }, { point: { ...at, phase: "click" } }, { end: { call: expect.any(String), stays: false } },
      { begin }, { point: { ...at, phase: "move" } }, { end: { call: expect.any(String), stays: true } },
    ]);
    expect(await using(bot)).toEqual({ deviceId: desk.id, name: "desktop-d", watch: "screen" });

    await endTurn(bot);
    await soon(() => shown(desk).at(-1)).toEqual({ done: { chat: bot.threadId } });
    await soon(() => keptSessions(desk)).toEqual([]);
    expect(await using(bot)).toBeNull();
  });

  it("shows the person at home where on that computer's screen it presses", async () => {
    const bot = await botOn(desk, "Mai");
    const computer = await turn(bot, "Press the button there");
    const live = await openSse(`${home.url}/api/events`);
    try {
      const press = call(computer, { name: "desktop_act", arguments: { command: "mouse-click", window_id: "w-1", window_xy: "30,40" } });
      await answerYourComputer(home.url, bot.threadId);
      expect(await press).toEqual(done);
      expect(await live.until((frame) => frame.kind === "computer-pointer")).toMatchObject({ botId: bot.id, threadId: bot.threadId, x: 30, y: 40, phase: "click", screen: { deviceId: desk.id, display: "1" } });
    } finally { live.close(); }
    await endTurn(bot);
  });

  it("stops at the person's Stop there, a script in its steps too, and asks again in the next turn", async () => {
    const bot = await botOn(desk, "Bo");
    const computer = await turn(bot, "Go through the list on my computer");
    const script = call(computer, { name: "run_script", arguments: { script: `
      await desktop("click", { ref_id: "@s1:e1" });
      try { await desktop("wait", {}); } catch {}
      await desktop("click", { ref_id: "@s1:e2" });` } });
    await answerYourComputer(home.url, bot.threadId);
    await soon(() => tools(desk).at(-1)).toEqual("desktop_wait");
    stopBots(desk, "pressed");
    const stopped = "The person stopped you on desktop-d. Nothing more runs there in this turn.";
    expect((await script).text).toContain(stopped);
    expect(await call(computer, CLICK)).toEqual(refused(stopped));
    await soon(() => tools(desk)).toEqual(["desktop_session_start", "desktop_click", "desktop_get", "desktop_wait", "cancelled desktop_wait", "desktop_session_end"]);

    await endTurn(bot);
    const next = call(await turn(bot, "Carry on with the list"), CLICK);
    await answerYourComputer(home.url, bot.threadId, "deny");
    expect(await next).toEqual(refused("The person said no to using this computer, so nothing ran."));
    expect(tools(desk)).toHaveLength(6);
    await endTurn(bot);
  });

  it("leaves the last step of a purchase to the person, in a script too", async () => {
    const bot = await botOn(desk, "Lin");
    expect((await api(home, "PATCH", "config", { permissions: { mode: "supervised" } })).status).toBe(200);
    const computer = await turn(bot, "Order the kettle on my computer");
    const find = call(computer, { name: "desktop_observe", arguments: { command: "find", name: "Place your order" } });
    await answerYourComputer(home.url, bot.threadId);
    expect((await find).text).toContain("Place your order");
    expect(await call(computer, CLICK)).toEqual(refused(COMPUTER_PURCHASE_REFUSAL));
    const script = await call(computer, { name: "run_script", arguments: { script: `
      const { match } = await desktop("find", { name: "Place your order" });
      try { await desktop("click", { ref_id: match.ref_id }); } catch {}
      await desktop("press", { combo: "tab" });` } });
    expect(script).toMatchObject({ failed: true, text: expect.stringContaining(COMPUTER_PURCHASE_REFUSAL) });
    expect(tools(desk).slice(1)).toEqual(["desktop_find", "desktop_find"]);
    await endTurn(bot);
  });

  it("takes the last step of a purchase once after the person confirmed it", async () => {
    const bot = await botOn(desk, "Pia");
    expect((await api(home, "PATCH", "config", { permissions: { mode: "supervised" } })).status).toBe(200);
    const { computer, agents } = await mountedFor(bot, "Order one kettle on my computer");
    const find = call(computer, { name: "desktop_observe", arguments: { command: "find", name: "Place your order" } });
    await answerYourComputer(home.url, bot.threadId);
    expect((await find).text).toContain("Place your order");

    const summary = { merchant: "Shop", items: [{ name: "Kettle", quantity: 1, price: "$45.00" }], total: "$45.00", payment_method: "Visa ending 4242" };
    const confirmed = api(home, "POST", "internal/purchase/confirm", { summary }, { authorization: `Bearer ${agentsEnv(agents).TAKO_COMMS_TOKEN}` });
    const waiting = async () => (await threadOf(bot)).find(({ card }) => card?.purchase && !card.answered)?.card;
    await soon(async () => Boolean(await waiting())).toEqual(true);
    expect((await api(home, "POST", `threads/${bot.threadId}/respond`, { requestId: (await waiting())!.requestId, behavior: "allow" }, await signInAsPerson(home.url))).status).toBe(200);
    expect((await confirmed).status).toBe(200);

    expect(await call(computer, CLICK)).toEqual(done);
    expect(await call(computer, CLICK)).toEqual(refused(COMPUTER_PURCHASE_REFUSAL));
    expect(clicks(desk)).toBe(1);
    await endTurn(bot);
  });

  it("hears that the person hasn't answered yet when its script ends first", async () => {
    const bot = await botOn(desk, "Kit");
    const computer = await turn(bot, "Sort the photos on my computer");
    const script = { name: "run_script", arguments: { script: `await desktop("click", { ref_id: "@s1:e1" });`, timeout_ms: 1_000 } };
    expect(await call(computer, script)).toEqual(refused(`${STILL_ASKING}\nSteps:\n1. desktop click: refused`));
    expect(asked(desk)).toEqual([]);
    const click = call(computer, CLICK);
    await answerYourComputer(home.url, bot.threadId);
    expect(await click).toEqual(done);
    await endTurn(bot);
  });

  it.each([
    ["Jo", "pressed", "stopped", "The person stopped you on this computer"],
    ["Kim", "used", "interrupted", "You were stopped because the person used the mouse or keyboard on this computer"],
    ["Lee", "locked", "locked", "You were stopped because this computer was locked"],
  ] as const)("says in the chat, once, why it was stopped there during a call (%s: %s)", async (name, why, state, told) => {
    const bot = await botOn(desk, name);
    const computer = await turn(bot, `Wait for ${name}'s scan on my computer`);
    const waiting = call(computer, WAIT);
    await answerYourComputer(home.url, bot.threadId);
    await soon(() => tools(desk).at(-1)).toEqual("desktop_wait");
    stopBots(desk, why);
    expect(await waiting).toEqual(refused(`${told} during this call. Part of it may have happened. Nothing more runs there in this turn.`));
    const line = { kind: "computer", state, name: "desktop-d" };
    expect(await troubles(bot)).toEqual([line]);
    await call(computer, CLICK);
    expect(await troubles(bot)).toEqual([line]);
    await endTurn(bot);
  });

  it("has to say which window a key press or a change of a window is for", async () => {
    const bot = await botOn(desk, "Mo");
    const computer = await turn(bot, "Save the letter on my computer");
    const act = (input: object) => call(computer, { name: "desktop_act", arguments: input });
    for (const command of [{ command: "press", combo: "ctrl+s" }, { command: "press", combo: "ctrl+s", headed: true }, { command: "maximize" }]) {
      expect(await act(command)).toEqual(refused(expect.stringContaining("needs window_id or app")));
    }
    expect([asked(desk), shown(desk)]).toEqual([[], []]);
    const saved = act({ command: "press", combo: "ctrl+s", window_id: "w-1" });
    await answerYourComputer(home.url, bot.threadId);
    expect(await saved).toEqual(done);
    expect(tools(desk).at(-1)).toBe("desktop_press");
    await endTurn(bot);
  });

  it("may read the app's own windows there but not press or type in them", async () => {
    const bot = await botOn(desk, "Pia");
    const computer = await turn(bot, "Answer the question in the other chat for me");
    const act = (input: object) => call(computer, { name: "desktop_act", arguments: input });
    const read = call(computer, { name: "desktop_observe", arguments: { command: "find", name: "Allow" } });
    await answerYourComputer(home.url, bot.threadId);
    await read;
    const keptOut = refused(expect.stringContaining("one of Tako's own windows, where only the person presses and types"));
    for (const command of [
      { command: "click", ref_id: "@app:e1" }, { command: "drag", from: "@s1:e1", to: "@app:e1", headed: true },
      { command: "press", combo: "return", window_id: "w-7" }, { command: "mouse-click", window_id: "w-7", window_xy: "5,5" },
    ]) expect(await act(command)).toEqual(keptOut);
    for (const window of [{ app: "Tako" }, { window_id: "w-+7" }]) expect(await act({ command: "press", combo: "return", ...window })).toEqual(refused(expect.stringContaining("needs the window_id")));
    expect(tools(desk).at(-1)).toBe("desktop_find");
    expect((await call(computer, { name: "desktop_observe", arguments: { command: "get", ref_id: "@app:e1", property: "text" } })).failed).toBe(false);

    writeFileSync(app(desk, "keeps-bots-out"), "");
    expect(await act({ command: "mouse-click", xy: "640,520", headed: true })).toEqual(keptOut);
    rmSync(app(desk, "keeps-bots-out"));
    expect(await act({ command: "press", combo: "return", window_id: "w-1" })).toEqual(done);
    await endTurn(bot);
  });

  it("ends what it is doing there when its turn is stopped at home", async () => {
    const bot = await botOn(desk, "Cy");
    const computer = await turn(bot, "Wait for the download on my computer");
    const waiting = call(computer, WAIT).catch(() => null);
    await answerYourComputer(home.url, bot.threadId);
    await soon(() => tools(desk).at(-1)).toEqual("desktop_wait");
    await endTurn(bot);
    await waiting;
    await soon(() => tools(desk).slice(-2)).toEqual(["cancelled desktop_wait", "desktop_session_end"]);
    await soon(() => shown(desk).map((told) => Object.keys(told)[0])).toEqual(["begin", "end", "done"]);
  });

  it("attaches a file it saved there in this turn, and no other file of the person's", async () => {
    const bot = await botOn(desk, "Ira");
    const mounted = await mountedFor(bot, "Send me the report from my computer");
    // Both servers read one disk here. The home never attaches from its own data folder, so these can only come from the other one.
    const file = (folder: string, name: string) => {
      const path = join(home.dataDir, folder, name);
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, `what ${name} says`);
      return path;
    };
    const report = file("Documents", "Báo cáo 100%.txt"), older = file("Documents", "older.txt"), hidden = file(".private", "key.txt");
    utimesSync(older, new Date(), new Date(Date.now() - 3_600_000));
    const { TAKO_HARNESS_URL, TAKO_COMMS_TOKEN } = agentsEnv(mounted.agents);
    const attach = async (path: string) => {
      const response = await fetch(`${TAKO_HARNESS_URL}/api/internal/attach-file`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${TAKO_COMMS_TOKEN}` }, body: JSON.stringify({ path: pathToFileURL(path).href }) });
      return await response.json() as { name?: string; error?: string };
    };
    expect((await attach(report)).error).toContain("can't be attached");
    const click = call(mounted.computer, CLICK);
    await answerYourComputer(home.url, bot.threadId);
    await click;
    expect(await attach(report)).toMatchObject({ name: "Báo cáo 100%.txt" });
    const [sent] = (await threadOf(bot)).flatMap(({ attachments = [] }) => attachments);
    expect(readFileSync(sent!.path, "utf8")).toBe("what Báo cáo 100%.txt says");
    expect((await attach(older)).error).toContain("was not saved during this turn");
    expect((await attach(hidden)).error).toContain("files in hidden folders");
    const agents = connectMcp(mounted.agents), { name, input } = useComputer(bot, home.id);
    await agents.request("tools/call", { name, arguments: input });
    await agents.close();
    expect((await attach(report)).error).toContain("lets you use only server-a");
    expect((await setComputer(bot, null)).status).toBe(200);
    stopBots(desk, "pressed");
    await soon(() => tools(desk).at(-1)).toEqual("desktop_session_end");
    expect((await attach(report)).error).toBe("The person doesn't let you use that computer now, so no file came from it.");
    await endTurn(bot);
  });

  it("shows no more pictures of a computer from the moment its setting no longer allows it there", async () => {
    const bot = await botOn(desk, "Ivy");
    await alwaysAllow(bot, desk);
    const mounted = await mountedFor(bot, "Press the button and show me");
    expect(await call(mounted.computer, CLICK)).toEqual(done);
    const headers = await signInAsPerson(home.url);
    const picture = async () => (await api(home, "POST", `bots/${bot.id}/computer-use/picture?threadId=${bot.threadId}`, {}, headers)).body.picture;
    expect(await picture()).toMatch(/^data:image\/jpeg;base64,/);
    const agents = connectMcp(mounted.agents), { name, input } = useComputer(bot, home.id);
    await agents.request("tools/call", { name, arguments: input });
    await agents.close();
    const before = asked(desk).length;
    expect(await picture()).toBeNull();
    expect(asked(desk)).toHaveLength(before);
    await endTurn(bot);
  });

  it("follows what the person set for it on that device, which only a person can change", async () => {
    const bot = await botOn(desk, "Di");
    const computer = await turn(bot, "Read my screen");
    const person = await signInAsPerson(home.url);
    const set = (may: string, headers?: Headers) => api(home, "PUT", `computer-use/${desk.id}/bots/${bot.id}`, { may }, headers);
    expect(await set("always")).toEqual({ status: 403, body: { error: "Only a person can change which bots may use a computer." } });
    expect((await set("never", person)).body).toEqual({ unavailable: null, bots: expect.arrayContaining([{ botId: bot.id, may: "never" }]) });
    expect(await call(computer, CLICK)).toEqual(refused("The person doesn't let you use desktop-d, so nothing ran."));
    await set("always", person);
    expect(await call(computer, CLICK)).toEqual(done);
    expect((await api(desk, "GET", `computer-use/${desk.id}`)).body.bots).toContainEqual({ botId: bot.id, may: "always" });
    await endTurn(bot);
  });

  it("is told that a locked computer can't be used, without a question to the person", async () => {
    const bot = await botOn(desk, "Eli");
    const computer = await turn(bot, "Close the window");
    writeFileSync(app(desk, "locked"), "");
    expect(await call(computer, CLICK)).toEqual(refused("desktop-d is locked, so nothing ran."));
    expect(await troubles(bot)).toEqual([{ kind: "computer", state: "locked", name: "desktop-d" }]);
    expect((await api(home, "GET", `computer-use/${desk.id}`)).body.unavailable).toBe("locked");
    rmSync(app(desk, "locked"));
    await endTurn(bot);
  });

  it.each([["chosen for the chat", (name: string) => botOn(home, name), "Fay"], ["with nothing chosen for the chat", botHere, "Hal"]] as const)("works the same way on the device its own server runs on, %s", async (_, made, name) => {
    const bot = await made(name);
    const click = call(await turn(bot, `Press the button here, ${name}`), CLICK);
    await answerYourComputer(home.url, bot.threadId);
    expect(await click).toEqual(done);
    expect([tools(home), tools(desk)]).toEqual([["desktop_session_start", "desktop_click", "desktop_get"], []]);
    await endTurn(bot);
  });

  it("stops, with every other chat and routine on that device, when the person stops them all there, and no chat elsewhere", async () => {
    const here = await botOn(home, "Zed"), elsewhere = await botOn(desk, "Abe");
    await turn(here, "Tidy the folder on my computer");
    await turn(elsewhere, "Tidy the other folder on my computer");
    const { bot: daily } = (await api(home, "POST", "bots", { name: "Daily", greeting: false })).body;
    await setComputer(daily, home.id);
    const { routine } = (await api(home, "POST", "routines", { name: "Tidy up", prompt: "Tidy up every day.", botId: daily.id, runOn: "here", enabled: false, schedule: { type: "daily", time: "10:00", weekdays: [1] } })).body;
    const { run } = (await api(home, "POST", `routines/${routine.id}/run`)).body;
    await soon(() => launchDumps(scratch).some((dump) => JSON.stringify(dump.prompt).includes("Tidy up every day."))).toEqual(true);

    expect((await api(home, "POST", "local-computer/interrupt", {})).status).toBe(200);
    await soon(() => isBusy(here)).toEqual(false);
    await soon(async () => (await api(home, "GET", "routines")).body.runs.find(({ id }: { id: string }) => id === run.id).status).toEqual("cancelled");
    expect(await isBusy(elsewhere)).toBe(true);
    await endTurn(elsewhere);
  });

  it("is told that a device the person removed can't be used, and so is the chat", async () => {
    const bot = await botOn(desk, "Ned");
    const computer = await turn(bot, "Rename the folder on my computer");
    await desk.unlink();
    expect(await call(computer, CLICK)).toEqual(refused("desktop-d is offline, so nothing ran."));
    expect(await troubles(bot)).toEqual([{ kind: "computer", state: "offline", name: "desktop-d" }]);
    await endTurn(bot);
    desk.relink();
    await soon(async () => (await api(home, "GET", "devices")).body.devices.some(({ id, online }: { id: string; online: boolean }) => id === desk.id && online)).toEqual(true);
  });

  it("is told when that device goes away during a call and stays offline, and the chat says it once", async () => {
    const bot = await botOn(desk, "Gus");
    const computer = await turn(bot, "Look at the report on my computer");
    const waiting = call(computer, WAIT);
    await answerYourComputer(home.url, bot.threadId);
    await soon(() => tools(desk).at(-1)).toEqual("desktop_wait");
    await desk.stop();
    expect((await waiting).text).toContain("Part of it may have happened: check before you repeat it.");
    const line = { kind: "computer", state: "lost", name: "desktop-d" };
    expect(await troubles(bot)).toEqual([line]);
    expect(await call(computer, CLICK)).toEqual(refused("desktop-d is offline, so nothing ran."));
    expect(await troubles(bot)).toEqual([line]);
    expect((await api(home, "GET", `computer-use/${desk.id}`)).body).toEqual({ unavailable: "offline", bots: [] });
    await endTurn(bot);
  });
});
