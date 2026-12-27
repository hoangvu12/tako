import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vite-plus/test";

import { MASCOT_INK } from "../../../packages/shared/bot-colors.ts";
import type { ComputerMay, ComputerStop } from "../../../packages/shared/computer-use.ts";
import type { WireBot, WireMessage } from "../../../packages/shared/wire.ts";
import { COMPUTER_PURCHASE_REFUSAL } from "../purchase-gate.ts";
import { checkerSaysYes } from "../testing/checker-says-yes.ts";
import { removeTempDir } from "../testing/cleanup.ts";
import { launchDumps } from "../testing/launch-dumps.ts";
import { launchLinkedServers, type LinkedServer, type LinkedServers } from "../testing/linked-servers.ts";
import { askMountedComputer } from "../testing/mounted-computer.ts";
import { agentsEnv } from "../testing/mounted-mcp.ts";
import { setMode } from "../testing/permission-mode.ts";
import { soon } from "../testing/scripted-bots.ts";
import { openSse } from "../testing/sse.ts";
import { answerYourComputer, openYourComputerCard, signInAsPerson } from "../testing/your-computer.ts";

const TESTING = join(dirname(fileURLToPath(import.meta.url)), "..", "testing");
const CLICK = { name: "desktop_act", arguments: { command: "click", ref_id: "@s1:e1" } };
const WAIT = { name: "desktop_observe", arguments: { command: "wait" } };
const SYSTEM = { win32: "Windows", darwin: "macOS", linux: "Linux" }[process.platform as string];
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
const setMay = async (may: ComputerMay, ...servers: LinkedServer[]) => {
  for (const { id } of servers) expect((await api(home, "PUT", `computer-use/${id}`, { may }, await signInAsPerson(home.url))).status).toBe(200);
};
const NEVER_ON_DESK = 'The person set desktop-d to "Never allow" (Settings > Permissions > Computers), so nothing ran. Don\'t try again while it is set: work on another computer, or ask the person to change it.';
async function answered(bot: Bot, count: number): Promise<void> {
  const stepCard = async () => (await threadOf(bot)).map(({ card }) => card).find((card) => card?.requestId && !card.computer && !card.answered && !card.dismissed);
  await soon(async () => {
    const card = await stepCard();
    if (card) await api(home, "POST", `threads/${bot.threadId}/respond`, { requestId: card.requestId, behavior: "allow" }, await signInAsPerson(home.url));
    return answers().length;
  }).toEqual(count);
}
async function withStepsAllowed<Result>(bot: Bot, work: Promise<Result>): Promise<Result> {
  let over = false;
  work.then(() => { over = true; }, () => { over = true; });
  while (!over) {
    const card = (await threadOf(bot)).map(({ card }) => card).find((card) => card?.requestId && !card.computer && !card.answered && !card.dismissed);
    if (card) await api(home, "POST", `threads/${bot.threadId}/respond`, { requestId: card.requestId, behavior: "allow" }, await signInAsPerson(home.url));
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return work;
}
const READ = "cat /etc/hostname";
const startThread = (title: string) => ({ name: "start_thread", server: "agents", input: { device: "desktop-d", title, message: "Look at the photos there" }, for: PRESS });
const openCards = async (bot: Bot) => (await threadOf(bot)).flatMap(({ card }) => card?.requestId && !card.answered && !card.dismissed ? [card.computer ? "computer" : "step"] : []);
const runCommand = (mounted: Record<string, any>, command: string) => api(home, "POST", "internal/run-command", { device: "desktop-d", command }, { authorization: `Bearer ${agentsEnv(mounted.agents).TAKO_COMMS_TOKEN}` });
const mayOn = async (server: LinkedServer) => (await api(home, "GET", `computer-use/${server.id}`, undefined, await signInAsPerson(home.url))).body.may;
const computerCards = async (bot: Bot) => (await threadOf(bot)).filter(({ card }) => card?.computer).length;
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
const actionOnDesk = (id: string, input: object) => ({ name: "tako_action", server: "agents", input: { action: id, input, device: "desktop-d" } });
const livingOnDesk = async (name: string): Promise<Bot> => (await api(desk, "POST", "bots", { name, greeting: false })).body.bot;
async function workFileOf(resident: Bot): Promise<string> {
  const folder = join((await api(desk, "GET", "storage/bot-files")).body.folder, resident.id, resident.threadId), file = join(folder, "draft.txt");
  mkdirSync(folder, { recursive: true });
  writeFileSync(file, "work");
  return file;
}
const runOn = (device: string, command: string) => ({ name: "run_command", server: "agents", input: { device, command } });
const answerOf = (text: string) => JSON.parse(text.split("\n")[0]!);
const clicks = (server: LinkedServer) => tools(server).filter((tool) => tool === "desktop_click").length;
const isBusy = async (bot: Bot) => ((await api(home, "GET", "bots?messages=0")).body.bots as WireBot[]).find((one) => one.id === bot.id)!.tasks!.find((task) => task.threadId === bot.threadId)!.busy ?? false;
async function scriptedBot(name: string): Promise<Bot> {
  const { bot } = (await api(home, "POST", "bots", { name, greeting: false })).body;
  expect((await api(home, "PATCH", `bots/${bot.id}`, { modelSelection: { instanceId: "scripted", model: "claude-sonnet-5" } })).status).toBe(200);
  return bot;
}
const PRESS = "Press the button";
let timesAsked = 0;
async function askToCall(bot: Bot, calls: ReadonlyArray<{ for?: string; [field: string]: unknown }>): Promise<void> {
  const text = `${PRESS} on my desktop, request ${++timesAsked}.`;
  writeFileSync(join(scratch, "calls.json"), JSON.stringify(calls.map((call) => ({ ...call, for: call.for && call.for !== PRESS ? call.for : text }))));
  rmSync(join(scratch, "results.jsonl"), { force: true });
  expect((await api(home, "POST", `bots/${bot.id}/messages`, { threadId: bot.threadId, text })).status).toBe(202);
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
      environment: { FAKE_CLAUDE_MODE: "slow", FAKE_CLAUDE_DUMP_DIR: scratch, FAKE_CLAUDE_SLOW_FINISH_GATE: join(scratch, "finish"), ...checkerSaysYes(scratch) },
    }, scripted: {
      driver: "claudeAgent", displayName: "Scripted", config: { cli: join(TESTING, "fake-claude-cli.ts") },
      environment: { FAKE_CLAUDE_TOOL_CALLS_FILE: join(scratch, "calls.json"), FAKE_CLAUDE_TOOL_RESULTS: join(scratch, "results.jsonl"), ...checkerSaysYes(scratch) },
    }, failing: {
      driver: "opencodeGo", displayName: "Fails to start", config: { cli: join(TESTING, "fake-acp-cli.ts") },
      environment: { FAKE_ACP_MODELS: "fixture/fails", FAKE_ACP_RPC_APPEND_FILE: join(scratch, "failing.jsonl"), FAKE_ACP_RPC_FAILURE_METHOD: "session/new", FAKE_ACP_RPC_FAILURE_FILE: join(scratch, "failure.json"), FAKE_ACP_RPC_FAILURE_GATE: join(scratch, "failure-gate") },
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
  await setMode(home.url, "full");
  await soon(openSessions).toEqual(0);
  await setMode(home.url, "auto");
  await setMay("ask", home, desk);
  for (const server of linked.servers) for (const file of [askedFile(server), app(server, "told.jsonl")]) rmSync(file, { force: true });
});

describe("a bot that chooses its computer", { timeout: 90_000 }, () => {
  it("sees the person's devices, picks one by name, and does the work there in the same turn once the person allowed it", async () => {
    const bot = await scriptedBot("Mia");
    await askToCall(bot, [click, pick(), pick("Desktop-D"), click]);
    await openYourComputerCard(home.url, bot.threadId);
    expect(answers()[0]).toEqual(refused('No computer is picked, so nothing ran. Pick one with select_computer first: "server-a", "desktop-d".'));
    const [listed, picked] = answers().slice(1).map(({ text }) => answerOf(text));
    const device = { kind: "device", system: SYSTEM, whose: "the person's own, with their apps, files and sign-ins", state: "on", permission: "Tako asks the person before your first action there in this chat" };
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
    await setMay("always", desk);
    await askToCall(bot, [pick("desktop-d"), click, { name: "request_sign_in", server: "agents", input: { site: "https://example.com/login", reason: "The invoices are behind it." } }]);
    await soon(async () => (await threadOf(bot)).find(({ kind }) => kind === "signin")?.signIn)
      .toEqual(expect.objectContaining({ site: "example.com", place: "local", computer: { deviceId: desk.id, name: "desktop-d" } }));
    await soon(() => isBusy(bot)).toEqual(false);
  });

  it("can't pick one nobody has", async () => {
    const bot = await scriptedBot("Noa");
    await askToCall(bot, [pick("Attic"), click]);
    await soon(answers).toEqual([
      refused("No computer has that name. The person's computers: server-a, desktop-d."),
      refused('No computer is picked, so nothing ran. Pick one with select_computer first: "server-a", "desktop-d".'),
    ]);
    expect(clicks(desk)).toBe(0);
  });

  it("ends the script it runs when it picks another computer", async () => {
    const bot = await botOn(desk, "Sol");
    await setMay("always", desk, home);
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

});

describe("the one choice the person made for a computer, the same for every bot", { timeout: 90_000 }, () => {
  it("on Ask every time, asks with one card in a chat, for the screen and for a command there, and not again in that chat", async () => {
    const bot = await scriptedBot("Uma");
    await askToCall(bot, [runOn("desktop-d", "echo reached"), pick("desktop-d"), click]);
    await answerYourComputer(home.url, bot.threadId);
    await answered(bot, 3);
    expect(answers()).toEqual([{ text: expect.stringMatching(/^Ran on desktop-d: exit code 0[^]*reached/), failed: false }, expect.anything(), done]);
    await soon(() => isBusy(bot)).toEqual(false);

    await askToCall(bot, [click]);
    await answered(bot, 1);
    expect(answers()).toEqual([done]);
    expect([await computerCards(bot), clicks(desk)]).toEqual([1, 2]);
  });

  it("on Ask every time, a no leaves the computer alone and the next request asks again", async () => {
    const bot = await scriptedBot("Van");
    await askToCall(bot, [pick("desktop-d"), click]);
    await answerYourComputer(home.url, bot.threadId, "deny");
    await soon(() => answers().length).toEqual(2);
    expect(answers()[1]).toEqual(refused(expect.stringContaining("so nothing ran")));
    await soon(() => isBusy(bot)).toEqual(false);

    await askToCall(bot, [pick("desktop-d"), click]);
    await answerYourComputer(home.url, bot.threadId);
    await answered(bot, 2);
    expect(answers()[1]).toEqual(done);
    expect([await computerCards(bot), clicks(desk)]).toEqual([2, 1]);
  });

  it.each(["supervised", "auto", "full"] as const)("on Ask every time, asks before a command that only reads and before a thread starts there, except with Full access (mode: %s)", async (mode) => {
    const cards = mode === "full" ? 0 : 1;
    for (const [name, step, result] of [[`Reads ${mode}`, runOn("desktop-d", READ), /^Ran on desktop-d: exit code 0/], [`Starts ${mode}`, startThread(`Photos ${mode}`), /\[thread id: [\w-]+\]/]] as const) {
      const bot = await scriptedBot(name);
      await setMode(home.url, mode);
      await askToCall(bot, [step]);
      if (cards) {
        await openYourComputerCard(home.url, bot.threadId);
        expect(answers()).toEqual([]);
        await answerYourComputer(home.url, bot.threadId);
      }
      await answered(bot, 1);
      expect(answers()[0]).toEqual({ text: expect.stringMatching(result), failed: false });
      expect(await computerCards(bot)).toBe(cards);
      await soon(() => isBusy(bot)).toEqual(false);
    }
  });

  it("on Ask every time in Supervised, asks about the computer first and about the press only after the yes", async () => {
    const bot = await scriptedBot("Presses");
    const before = clicks(desk);
    await setMode(home.url, "supervised");
    await askToCall(bot, [pick("desktop-d"), click]);
    await openYourComputerCard(home.url, bot.threadId);
    expect([await openCards(bot), answers().length, clicks(desk) - before]).toEqual([["computer"], 1, 0]);

    await answerYourComputer(home.url, bot.threadId);
    await soon(() => openCards(bot)).toEqual(["step"]);
    await answered(bot, 2);
    expect([answers()[1], clicks(desk) - before]).toEqual([done, 1]);
    await soon(() => isBusy(bot)).toEqual(false);
  });

  it.each([["a command", runOn("desktop-d", READ)], ["a thread start", startThread("Late photos")]] as const)("holds %s that waited for its own yes to a Never allow set in the meantime", async (what, step) => {
    const bot = await scriptedBot(`Waits for ${what}`);
    await setMode(home.url, "supervised");
    await askToCall(bot, [step]);
    await answerYourComputer(home.url, bot.threadId);
    await soon(() => openCards(bot)).toEqual(["step"]);
    await setMay("never", desk);
    await answered(bot, 1);
    expect(answers()[0]).toEqual(refused(expect.stringContaining(NEVER_ON_DESK)));
    await soon(() => isBusy(bot)).toEqual(false);
  });

  it("settles a waiting card as refused when the computer is set to Never allow, and that card can't open the computer again", async () => {
    const bot = await scriptedBot("Nell");
    await askToCall(bot, [runOn("desktop-d", READ)]);
    const { requestId } = await openYourComputerCard(home.url, bot.threadId);
    await setMay("never", desk);
    await soon(() => answers()).toEqual([refused(NEVER_ON_DESK)]);
    expect(await openCards(bot)).toEqual([]);
    for (const always of [true, false]) await api(home, "POST", `threads/${bot.threadId}/respond`, { requestId, behavior: "allow", always }, await signInAsPerson(home.url));
    expect(await mayOn(desk)).toBe("never");
  });

  it("settles every waiting card for a computer with a yes when it is set to Always allow", async () => {
    const [first, second] = [await scriptedBot("Olga"), await botOn(desk, "Otto")];
    await askToCall(first, [runOn("desktop-d", "echo reached")]);
    await openYourComputerCard(home.url, first.threadId);
    const pressed = call(await turn(second, "Press the red button on my computer"), CLICK);
    await openYourComputerCard(home.url, second.threadId);
    await setMay("always", desk);
    await answered(first, 1);
    expect([answers()[0], await pressed]).toEqual([{ text: expect.stringContaining("reached"), failed: false }, done]);
    expect([await openCards(first), await openCards(second)]).toEqual([[], []]);
    await endTurn(second);
  });

  it("asks once when the screen and a command there both need the yes at the same moment", async () => {
    const bot = await botOn(desk, "Pat");
    const mounted = await mountedFor(bot, "Press the button and read the name of my computer");
    const pressed = call(mounted.computer, CLICK), ran = runCommand(mounted, READ);
    await openYourComputerCard(home.url, bot.threadId);
    await new Promise((resolve) => setTimeout(resolve, 1_500));
    expect(await computerCards(bot)).toBe(1);
    await answerYourComputer(home.url, bot.threadId);
    expect([await pressed, (await withStepsAllowed(bot, ran)).status, await computerCards(bot)]).toEqual([done, 200, 1]);
    await endTurn(bot);
  });

  it("asks in a chat that used the computer with Full access once the person leaves Full access", async () => {
    const bot = await scriptedBot("Quy");
    await setMode(home.url, "full");
    await askToCall(bot, [runOn("desktop-d", READ), pick("desktop-d"), click]);
    await soon(() => answers().length).toEqual(3);
    await soon(() => isBusy(bot)).toEqual(false);
    await setMode(home.url, "supervised");
    await askToCall(bot, [runOn("desktop-d", READ)]);
    await openYourComputerCard(home.url, bot.threadId);
    expect(answers()).toEqual([]);
    await answerYourComputer(home.url, bot.threadId);
    await answered(bot, 1);
  });

  it("asks before a command there in the turn the person stopped the bot on that computer", async () => {
    const bot = await botOn(desk, "Rae");
    const mounted = await mountedFor(bot, "Wait on my computer");
    const waiting = call(mounted.computer, WAIT);
    await answerYourComputer(home.url, bot.threadId);
    await soon(() => tools(desk).at(-1)).toEqual("desktop_wait");
    stopBots(desk, "pressed");
    await waiting;
    const ran = runCommand(mounted, READ);
    await openYourComputerCard(home.url, bot.threadId);
    expect(await computerCards(bot)).toBe(2);
    await answerYourComputer(home.url, bot.threadId, "deny");
    expect((await ran).status).toBe(403);
    await endTurn(bot);
  });

  it.each(["supervised", "auto", "full"] as const)("on Ask every time, asks before an Action reads a folder there, except with Full access, and never for the chat of a bot that lives there (mode: %s)", async (mode) => {
    const [bot, resident] = [await scriptedBot(`Scouts ${mode}`), await livingOnDesk(`Lives there ${mode}`)];
    await setMode(home.url, mode);
    await askToCall(bot, [actionOnDesk("thread.messages", { id: resident.threadId })]);
    await answered(bot, 1);
    expect([answers()[0]!.failed, await computerCards(bot)]).toEqual([false, 0]);
    await soon(() => isBusy(bot)).toEqual(false);

    await askToCall(bot, [actionOnDesk("team.scout", { cwd: "/tmp" })]);
    if (mode !== "full") {
      await openYourComputerCard(home.url, bot.threadId);
      expect(answers()).toEqual([]);
      await answerYourComputer(home.url, bot.threadId);
    }
    await answered(bot, 1);
    expect([answers()[0]!.failed, await computerCards(bot)]).toEqual([false, mode === "full" ? 0 : 1]);
    await soon(() => isBusy(bot)).toEqual(false);
  });

  it.each(["supervised", "auto", "full"] as const)("on Never allow, lets no Action read a folder or a work thread there, add a tool server there or make it Home, and still reads the chat of a bot that lives there (mode: %s)", async (mode) => {
    const [bot, resident] = [await scriptedBot(`Acts ${mode}`), await livingOnDesk(`Stays there ${mode}`)];
    await setMode(home.url, "full");
    await askToCall(bot, [startThread(`Sorting ${mode}`)]);
    await soon(() => answers().length).toEqual(1);
    const workThread = /\[thread id: ([\w-]+)\]/.exec(answers()[0]!.text)![1]!;
    await soon(() => isBusy(bot)).toEqual(false);

    await setMode(home.url, mode);
    await setMay("never", desk);
    await askToCall(bot, [
      actionOnDesk("team.scout", { cwd: "/tmp" }), actionOnDesk("thread.messages", { id: workThread }), actionOnDesk("thread.export", { id: workThread }),
      actionOnDesk("mcp.add", { name: "notes", command: "true" }), action("home.set", { home: "desktop-d" }), actionOnDesk("thread.messages", { id: resident.threadId }),
    ]);
    await answered(bot, 6);
    expect(answers().map(({ failed, text }) => failed && text.includes(NEVER_ON_DESK))).toEqual([true, true, true, true, true, false]);
    expect([await computerCards(bot), (await api(home, "GET", "home")).body.home === desk.id]).toEqual([0, false]);
    await soon(() => isBusy(bot)).toEqual(false);
  });

  it.each(["supervised", "auto", "full"] as const)("on Never allow, lets no Action reach a folder, its files, the tool servers or the browser there through a bot that lives there or bring that bot here, and leaves that bot's own name to the mode (mode: %s)", async (mode) => {
    const [bot, resident] = [await scriptedBot(`Points ${mode}`), await livingOnDesk(`Has a folder ${mode}`)];
    await soon(async () => (await api(home, "GET", `threads/${resident.threadId}/messages?limit=1`)).status).toEqual(200);
    const work = await workFileOf(resident);
    await setMode(home.url, mode);
    await setMay("never", desk);
    await askToCall(bot, [
      action("storage.clean-chat", { bot: resident.id, conversation: resident.threadId }), action("mcp.add", { name: `tools-${mode}`, command: "true", bot: resident.id }), action("browser-sites", { bot: resident.id }),
      action("bot.set-cwd", { id: resident.id, cwd: scratch }), action("thread.reference-files", { id: resident.threadId }), action("thread.create-with-cwd", { id: resident.id, cwd: scratch }),
      action("device-move.start", { botId: resident.id, deviceId: home.id }), action("bot.set-name", { id: resident.id, name: `Renamed ${mode}` }),
    ]);
    await answered(bot, 8);
    expect(answers().map(({ failed, text }) => failed && text.includes(NEVER_ON_DESK))).toEqual([true, true, true, true, true, true, true, false]);
    expect([answers()[7]!.failed, existsSync(work), JSON.stringify((await api(desk, "GET", "mcp/servers")).body).includes(`tools-${mode}`)]).toEqual([false, true, false]);
    await soon(() => isBusy(bot)).toEqual(false);
  });

  it("on Always allow, shows a bot the work folders there in its list of every chat's folder, and on the other two choices leaves them out without a card", async () => {
    const [bot, resident] = [await botHere("Tidies"), await livingOnDesk("Keeps files")];
    await workFileOf(resident);
    const { TAKO_COMMS_TOKEN } = agentsEnv((await mountedFor(bot, "Tidy up the work folders")).agents);
    const listed = async () => {
      const { status, body } = await api(home, "POST", "internal/tako-action", { action: "storage.bot-files" }, { authorization: `Bearer ${TAKO_COMMS_TOKEN}` });
      return { status, namesIt: body.data.bots.some(({ botId }: { botId: string }) => botId === resident.id) };
    };
    expect(await listed()).toEqual({ status: 200, namesIt: false });
    await setMay("always", desk);
    await soon(listed).toEqual({ status: 200, namesIt: true });
    await setMay("never", desk);
    expect(await listed()).toEqual({ status: 200, namesIt: false });
    expect(await computerCards(bot)).toBe(0);
    await endTurn(bot);
  });

  it("on Always allow, still finds the chats and work folders there in the turn the person stopped the bot on that computer", async () => {
    const [bot, resident] = [await botOn(desk, "Looks again"), await livingOnDesk("Pickles")];
    await workFileOf(resident);
    await setMay("always", desk);
    const said = "Pickle the gherkins", thread = await threadOnDesk(bot, said), there = agentsEnv(thread.mounted.agents).TAKO_THREAD_ID;
    const mounted = await mountedFor(bot, "Look around on my computer");
    const { TAKO_COMMS_TOKEN } = agentsEnv(mounted.agents);
    const ask = async (body: object) => (await api(home, "POST", "internal/tako-action", body, { authorization: `Bearer ${TAKO_COMMS_TOKEN}` })).body.data;
    const found = async () => ({
      thread: (await ask({ action: "search", input: { q: said } })).hits.some(({ threadId }: { threadId: string }) => threadId === there),
      folder: (await ask({ action: "storage.bot-files" })).bots.some(({ botId }: { botId: string }) => botId === resident.id),
    });
    await soon(found).toEqual({ thread: true, folder: true });
    const waiting = call(mounted.computer, WAIT);
    await soon(() => tools(desk).at(-1)).toEqual("desktop_wait");
    stopBots(desk, "pressed");
    await waiting;
    expect(await found()).toEqual({ thread: true, folder: true });
    expect(await computerCards(bot)).toBe(0);
    await thread.end();
    await endTurn(bot);
  });

  it("holds a tool server for a bot that lives there to a Never allow set while its card was open", async () => {
    const [bot, resident] = [await scriptedBot("Adds tools"), await livingOnDesk("Gets tools")];
    await soon(async () => (await api(home, "GET", `threads/${resident.threadId}/messages?limit=1`)).status).toEqual(200);
    await setMode(home.url, "supervised");
    await setMay("always", desk);
    await askToCall(bot, [action("mcp.add", { name: "late-tools", command: "true", bot: resident.id })]);
    await soon(() => openCards(bot)).toEqual(["step"]);
    await setMay("never", desk);
    await answered(bot, 1);
    expect(answers()[0]).toEqual(refused(expect.stringContaining(NEVER_ON_DESK)));
    expect(JSON.stringify((await api(desk, "GET", "mcp/servers")).body)).not.toContain("late-tools");
    await soon(() => isBusy(bot)).toEqual(false);
  });

  it("holds an Action whose card was still open to a Never allow set in the meantime", async () => {
    const bot = await scriptedBot("Makes a bot");
    await setMode(home.url, "supervised");
    await askToCall(bot, [action("bot.create-on-device", { onDevice: desk.id, name: "Too late" })]);
    await answerYourComputer(home.url, bot.threadId);
    await soon(() => openCards(bot)).toEqual(["step"]);
    await setMay("never", desk);
    await answered(bot, 1);
    expect(answers()[0]).toEqual(refused(expect.stringContaining(NEVER_ON_DESK)));
    expect(((await api(desk, "GET", "bots?messages=0")).body.bots as WireBot[]).map(({ name }) => name)).not.toContain("Too late");
    await soon(() => isBusy(bot)).toEqual(false);
  });

  it("with Always allow on the card, lets every bot work there from then on", async () => {
    const [first, second] = [await scriptedBot("Asks first"), await scriptedBot("Comes after")];
    await askToCall(first, [runOn("desktop-d", "echo reached")]);
    const { requestId } = await openYourComputerCard(home.url, first.threadId);
    expect((await api(home, "POST", `threads/${first.threadId}/respond`, { requestId, behavior: "allow", always: true }, await signInAsPerson(home.url))).status).toBe(200);
    await answered(first, 1);
    await soon(() => isBusy(first)).toEqual(false);
    await askToCall(second, [runOn("desktop-d", "echo reached")]);
    await answered(second, 1);
    expect([answers()[0]!.failed, await computerCards(second), await mayOn(desk)]).toEqual([false, 0, "always"]);
    await soon(() => isBusy(second)).toEqual(false);
  });

  it.each(["supervised", "auto"] as const)("on Ask every time, asks before a bot reads or messages its thread there (mode: %s)", async (mode) => {
    const bot = await scriptedBot(`Follows ${mode}`);
    await setMode(home.url, "full");
    await askToCall(bot, [startThread(`Albums ${mode}`)]);
    await soon(() => answers().length).toEqual(1);
    const threadId = /\[thread id: ([\w-]+)\]/.exec(answers()[0]!.text)![1]!;
    await soon(async () => (await threadOf(bot)).some(({ text }) => text?.startsWith(`#Albums ${mode} on desktop-d finished`))).toEqual(true);
    await soon(() => isBusy(bot)).toEqual(false);

    await setMode(home.url, mode);
    await askToCall(bot, [
      { name: "read_thread", server: "agents", input: { thread_id: threadId }, for: PRESS },
      { name: "message_thread", server: "agents", input: { thread_id: threadId, message: "Sort the videos too" }, for: PRESS },
    ]);
    await openYourComputerCard(home.url, bot.threadId);
    expect(answers()).toEqual([]);
    await answerYourComputer(home.url, bot.threadId);
    await answered(bot, 2);
    expect([answers().map(({ failed }) => failed), await computerCards(bot)]).toEqual([[false, false], 1]);
    await soon(() => isBusy(bot)).toEqual(false);
  });

  it("on Always allow, every bot works there with no card", async () => {
    await setMay("always", desk);
    for (const name of ["Wes", "Xia"]) {
      const bot = await scriptedBot(name);
      await askToCall(bot, [pick("desktop-d"), click]);
      await soon(() => answers().at(-1)).toEqual(done);
      await soon(() => isBusy(bot)).toEqual(false);
      expect(await computerCards(bot)).toBe(0);
    }
  });

  it("with Full access, works on a computer on Ask every time with no card", async () => {
    const bot = await scriptedBot("Yan");
    await setMode(home.url, "full");
    await askToCall(bot, [pick("desktop-d"), click, runOn("desktop-d", "echo reached")]);
    await soon(() => answers().length).toEqual(3);
    expect(answers().slice(1)).toEqual([done, { text: expect.stringMatching(/^Ran on desktop-d: exit code 0[^]*reached/), failed: false }]);
    await soon(() => isBusy(bot)).toEqual(false);
    expect(await computerCards(bot)).toBe(0);
  });

  it.each(["supervised", "auto", "full"] as const)("on Never allow, gets onto that computer no way, is told which setting does it, and nothing asks (mode: %s)", async (mode) => {
    const bot = await scriptedBot(`Kept ${mode}`), message = "Look around over there", mark = join(scratch, `ran-${mode}`);
    await setMode(home.url, mode);
    await setMay("never", desk);
    const ways = [
      pick("desktop-d"),
      runOn("desktop-d", `echo reached > '${mark}'`),
      runOn("desktop-d", READ),
      { name: "start_thread", server: "agents", input: { device: "desktop-d", title: "Look around", message } },
      action("device-thread.start", { id: bot.id, threadId: bot.threadId, device: "desktop-d", message }),
      action("device-move.start", { botId: bot.id, deviceId: desk.id }),
      action("bot.create-on-device", { onDevice: desk.id, name: "Stand-in" }),
      { ...action("bot.create", { name: "Stand-in" }), input: { action: "bot.create", input: { name: "Stand-in" }, device: "desktop-d" } },
    ];
    await askToCall(bot, ways);
    await soon(() => answers()).toEqual(ways.map(() => refused(expect.stringContaining(NEVER_ON_DESK))));
    await soon(() => isBusy(bot)).toEqual(false);
    expect(existsSync(mark)).toBe(false);
    expect((await threadOf(bot)).filter(({ card }) => card)).toEqual([]);
  });

  it("on Never allow, still works on another computer the bot is told to use", async () => {
    const bot = await scriptedBot("Bea");
    await setMay("never", desk);
    await setMay("always", home);
    await askToCall(bot, [pick("desktop-d"), pick("server-a"), click]);
    await soon(() => answers().length).toEqual(3);
    expect([answers()[0], answers()[2]]).toEqual([refused(NEVER_ON_DESK), done]);
    expect([clicks(desk), clicks(home)]).toEqual([0, 1]);
  });

  it("holds a bot to Never allow from its next call on when the person sets it during a turn", async () => {
    const bot = await botOn(desk, "Quin");
    await setMay("always", desk);
    const computer = await turn(bot, "Press the button twice");
    expect(await call(computer, CLICK)).toEqual(done);
    await setMay("never", desk);
    expect(await call(computer, CLICK)).toEqual(refused(NEVER_ON_DESK));
    expect(clicks(desk)).toBe(1);
    await endTurn(bot);
  });

  it("ends a bot's thread on another device the moment that device is set to Never allow", async () => {
    const { bot } = (await api(home, "POST", "bots", { name: "Ines", greeting: false })).body;
    await setMay("always", desk);
    const there = await threadOnDesk(bot, "Work over there");
    expect((await choose(desk, there.mounted, "desktop-d")).status).toBe(200);
    expect(await call(there.mounted.computer, CLICK)).toEqual(done);
    await setMay("never", desk);
    await expect(call(there.mounted.computer, CLICK)).rejects.toThrow("unauthorized");
    await there.end();
  });

  it("says in the bot's chat which setting stopped its thread there", async () => {
    const bot = await scriptedBot("Cut short");
    await setMode(home.url, "full");
    await askToCall(bot, [
      { name: "start_thread", server: "agents", input: { device: "desktop-d", title: "Long job", message: "Work for an hour" }, for: PRESS },
      { name: "list_threads", server: "agents", input: {}, for: "Work for an hour", hold: true },
    ]);
    await answered(bot, 1);
    const threadId = /\[thread id: ([\w-]+)\]/.exec(answers()[0]!.text)![1]!;
    await soon(async () => (await api(desk, "GET", `threads/${threadId}/messages?limit=50`)).body.messages?.some(({ tool }: WireMessage) => tool?.name === "list_threads")).toEqual(true);
    await setMay("never", desk);
    await soon(async () => (await threadOf(bot)).find(({ text }) => text?.startsWith("#Long job on desktop-d failed"))?.text).toEqual(expect.stringContaining('The person set desktop-d to "Never allow" (Settings > Permissions > Computers), which stopped this thread.'));
    await soon(() => isBusy(bot)).toEqual(false);
  });

  it("ends a job a thread left running there when the computer is set to Never allow, and does not start it again after a restart", async () => {
    const bot = await scriptedBot("Leaves a job"), beats = join(scratch, "beats"), launches = join(scratch, "job-launches");
    const lineCount = (file: string) => (existsSync(file) ? readFileSync(file, "utf8").split("\n").length : 0);
    await setMode(home.url, "full");
    await askToCall(bot, [
      { name: "start_thread", server: "agents", input: { device: "desktop-d", title: "Beats", message: "Keep the beat" }, for: PRESS },
      { name: "background_job", server: "agents", input: { action: "start", label: "Beat", command: `echo up >> '${launches}'; while true; do echo beat >> '${beats}'; sleep 0.2; done` }, for: "Keep the beat" },
    ]);
    await soon(() => lineCount(beats) > 2).toEqual(true);
    await soon(async () => (await threadOf(bot)).some(({ text }) => text?.startsWith("#Beats on desktop-d finished"))).toEqual(true);
    await setMay("never", desk);
    await desk.stop();
    await desk.start();
    const saved = () => JSON.parse(readFileSync(join(desk.dataDir, "jobs.json"), "utf8")).jobs.find(({ label }: { label: string }) => label === "Beat");
    expect(saved()).toMatchObject({ state: "stopped", starts: 1 });
    expect(lineCount(launches)).toBe(2);
    await soon(async () => (await api(home, "GET", "devices")).body.devices.find(({ id }: { id: string }) => id === desk.id)?.online).toEqual(true);
    await soon(() => isBusy(bot)).toEqual(false);
  });

  it("settles a screen step that waits for its own yes as refused when the computer is set to Never allow", async () => {
    const bot = await scriptedBot("Waits to press"), before = clicks(desk);
    await setMode(home.url, "supervised");
    await askToCall(bot, [pick("desktop-d"), click]);
    await answerYourComputer(home.url, bot.threadId);
    await soon(() => openCards(bot)).toEqual(["step"]);
    await setMay("never", desk);
    await soon(() => answers().length).toEqual(2);
    expect([answers()[1], await openCards(bot), clicks(desk) - before]).toEqual([refused(expect.stringContaining(NEVER_ON_DESK)), [], 0]);
    await soon(() => isBusy(bot)).toEqual(false);
  });

  it("does not start a finished thread on a computer on Never allow again", async () => {
    const bot = await scriptedBot("Tam");
    await setMay("always", desk);
    await askToCall(bot, [{ name: "start_thread", server: "agents", input: { device: "desktop-d", title: "Sort the photos", message: "Sort them there" }, for: PRESS }]);
    await soon(() => answers().length).toEqual(1);
    const threadId = /\[thread id: ([\w-]+)\]/.exec(answers()[0]!.text)![1]!;
    await soon(async () => (await threadOf(bot)).some(({ text }) => text?.startsWith("#Sort the photos on desktop-d finished"))).toEqual(true);
    await soon(() => isBusy(bot)).toEqual(false);

    await setMay("never", desk);
    await soon(async () => {
      await askToCall(bot, [{ name: "message_thread", server: "agents", input: { thread_id: threadId, message: "Sort the videos too" }, for: PRESS }]);
      await soon(() => answers().length).toEqual(1);
      await soon(() => isBusy(bot)).toEqual(false);
      return answers()[0];
    }).toEqual(refused(expect.stringContaining(NEVER_ON_DESK)));
  });

  describe("threads a thread there started itself", () => {
    const onDesk = async (threadId: string): Promise<WireMessage[]> => (await api(desk, "GET", `threads/${threadId}/messages?limit=50`)).body.messages;
    const own = (name: string, input: object) => ({ name, server: "agents", input, for: PRESS });
    async function threadWithHelper(bot: Bot, title: string, helperStep: object = {}): Promise<{ worker: string; helper: string }> {
      await setMode(home.url, "full");
      const said = `Get help with ${title}`;
      await askToCall(bot, [
        own("start_thread", { device: "desktop-d", title, message: said }),
        { name: "start_thread", server: "agents", input: { title: `Helper of ${title}`, message: `Sort ${title}` }, for: said },
        { name: "list_threads", server: "agents", input: {}, for: `Sort ${title}`, ...helperStep },
      ]);
      const ids = () => answers().flatMap(({ text }) => /\[thread id: ([\w-]+)\]/.exec(text)?.[1] ?? []);
      const known = async () => {
        const found = [...new Set(ids())], rows = await Promise.all(found.map(onDesk));
        return { worker: found.find((_, at) => rows[at]!.some(({ text }) => text?.includes(said))), helper: found.find((_, at) => rows[at]!.some(({ text }) => text?.includes(`Sort ${title}`))) };
      };
      await soon(async () => Object.values(await known()).every(Boolean)).toEqual(true);
      return await known() as { worker: string; helper: string };
    }
    const settled = async (bot: Bot, title: string) => {
      await soon(async () => (await threadOf(bot)).some(({ text }) => text?.startsWith(`#${title} on desktop-d finished`))).toEqual(true);
      await soon(() => isBusy(bot)).toEqual(false);
    };

    it.each(["supervised", "auto", "full"] as const)("asks on Ask every time before a bot reads or messages one, and refuses both on Never allow (mode: %s)", async (mode) => {
      const bot = await scriptedBot(`Reaches deep ${mode}`), title = `Slides ${mode}`;
      const { helper } = await threadWithHelper(bot, title);
      await settled(bot, title);
      const steps = [own("read_thread", { thread_id: helper }), own("message_thread", { thread_id: helper, message: "Sort the videos too" })];

      await setMode(home.url, mode);
      await askToCall(bot, steps);
      if (mode !== "full") {
        await openYourComputerCard(home.url, bot.threadId);
        expect(answers()).toEqual([]);
        await answerYourComputer(home.url, bot.threadId);
      }
      await answered(bot, 2);
      expect([answers().map(({ failed }) => failed), await computerCards(bot)]).toEqual([[false, false], mode === "full" ? 0 : 1]);
      await soon(() => isBusy(bot)).toEqual(false);

      await setMay("never", desk);
      await askToCall(bot, steps);
      await answered(bot, 2);
      expect(answers()).toEqual(steps.map(() => refused(expect.stringContaining(NEVER_ON_DESK))));
      await soon(() => isBusy(bot)).toEqual(false);
    });

    it.each(["supervised", "auto", "full"] as const)("are kept from an Action that names only the thread, on Never allow (mode: %s)", async (mode) => {
      const bot = await scriptedBot(`Names no computer ${mode}`), title = `Letters ${mode}`;
      const { worker, helper } = await threadWithHelper(bot, title);
      await settled(bot, title);
      await soon(async () => (await Promise.all([worker, helper].map((id) => api(home, "GET", `threads/${id}/messages?limit=1`)))).map(({ status }) => status)).toEqual([200, 200]);

      await setMode(home.url, mode);
      await setMay("never", desk);
      await askToCall(bot, [action("thread.messages", { id: worker }), action("thread.messages", { id: helper }), action("thread.export", { id: worker }), action("thread.set-title", { id: bot.id, threadId: worker, title: "Renamed" })]);
      await answered(bot, 4);
      expect(answers()).toEqual([1, 2, 3, 4].map(() => refused(expect.stringContaining(NEVER_ON_DESK))));
      await soon(() => isBusy(bot)).toEqual(false);
    });

    it("are left out of a bot's search of every chat on Never allow, and on Ask every time until the person said yes in that chat", async () => {
      const bot = await scriptedBot("Searches"), title = "Marmalade";
      const { worker } = await threadWithHelper(bot, title);
      await settled(bot, title);
      const search = async () => {
        await askToCall(bot, [action("search", { q: "Get help with Marmalade" })]);
        await answered(bot, 1);
        await soon(() => isBusy(bot)).toEqual(false);
        return { failed: answers()[0]!.failed, found: answers()[0]!.text.includes(worker), cards: await openCards(bot) };
      };
      await soon(search).toEqual({ failed: false, found: true, cards: [] });
      await setMode(home.url, "auto");
      expect(await search()).toEqual({ failed: false, found: false, cards: [] });
      await askToCall(bot, [own("run_command", { device: "desktop-d", command: READ })]);
      await answerYourComputer(home.url, bot.threadId);
      await answered(bot, 1);
      await soon(() => isBusy(bot)).toEqual(false);
      expect(await search()).toEqual({ failed: false, found: true, cards: [] });
      await setMay("never", desk);
      expect(await search()).toEqual({ failed: false, found: false, cards: [] });
    });

    it("do not wake one with a wait that ends once the computer is on Never allow", async () => {
      const bot = await scriptedBot("Waits there"), title = "Late photos", file = join(scratch, "photos-are-in");
      const { helper } = await threadWithHelper(bot, title, { name: "wait_until", input: { label: "the photos", kind: "file_exists", path: file, follow_up: "Sort the photos that came in" } });
      await settled(bot, title);
      await soon(async () => (await api(desk, "GET", "waits")).body.waits?.some((wait: { threadId: string }) => wait.threadId === helper)).toEqual(true);

      await setMay("never", desk);
      writeFileSync(file, "");
      const followUp = async () => (await api(desk, "GET", "routines")).body.runs.find((run: { prompt: string }) => run.prompt.includes("Sort the photos that came in"));
      await soon(async () => (await followUp())?.status).toEqual("failed");
      const { threadId } = await followUp();
      await soon(async () => (await onDesk(threadId)).some(({ text }) => text?.includes('The person set desktop-d to "Never allow"'))).toEqual(true);
      expect((await onDesk(threadId)).some(({ text }) => text?.includes("Sort the photos that came in"))).toBe(false);
    });

    it("do not start it again with their result once the computer is on Never allow", async () => {
      const bot = await scriptedBot("Outlives"), title = "Old slides";
      const { worker, helper } = await threadWithHelper(bot, title, { hold: true });
      await soon(async () => (await onDesk(worker)).some(({ role, kind }) => role === "bot" && kind === "text")).toEqual(true);
      const replies = async () => (await onDesk(worker)).filter(({ role, kind }) => role === "bot" && kind === "text").length;
      const before = await replies();

      await setMay("never", desk);
      expect((await api(desk, "POST", `bots/${bot.id}/messages`, { threadId: helper, text: "Finish now" }, await signInAsPerson(desk.url))).status).toBe(202);
      await soon(async () => (await onDesk(worker)).some(({ tool }) => tool?.name.includes('The person set desktop-d to "Never allow"'))).toEqual(true);
      expect(await replies()).toBe(before);
    });
  });

  it("asks which computer is meant when two have the same name, and works on neither", async () => {
    const bot = await scriptedBot("Which one");
    const rename = async (name: string) => expect((await api(home, "PATCH", `devices/${home.id}`, { name }, await signInAsPerson(home.url))).status).toBe(200);
    await setMode(home.url, "full");
    await rename("desktop-d");
    try {
      await askToCall(bot, [runOn("desktop-d", "echo reached"), pick("desktop-d"), actionOnDesk("thread.messages", { id: bot.threadId })]);
      await answered(bot, 3);
      expect(answers()).toEqual([1, 2, 3].map(() => refused(expect.stringContaining('The person has 2 computers named "desktop-d". Ask them which one they mean'))));
      await soon(() => isBusy(bot)).toEqual(false);
    } finally {
      await rename("server-a");
    }
  });

  it("on Ask every time, asks before a bot that lives there is brought here, and a no leaves it there", async () => {
    const [bot, resident] = [await scriptedBot("Brings home"), await livingOnDesk("Stays put")];
    await soon(async () => (await api(home, "GET", `threads/${resident.threadId}/messages?limit=1`)).status).toEqual(200);
    await askToCall(bot, [action("device-move.start", { botId: resident.id, deviceId: home.id })]);
    await answerYourComputer(home.url, bot.threadId, "deny");
    await soon(() => answers().length).toEqual(1);
    expect(answers()[0]!.failed).toBe(true);
    expect(((await api(desk, "GET", "bots?messages=0")).body.bots as WireBot[]).some(({ id, movedTo }) => id === resident.id && !movedTo)).toBe(true);
    await soon(() => isBusy(bot)).toEqual(false);
  });

  it("on Never allow, the person can still start a thread there or move a bot there themselves", async () => {
    const { bot } = (await api(home, "POST", "bots", { name: "Oda", greeting: false })).body;
    await setMay("never", desk);
    const start = (headers?: Headers) => api(home, "POST", `bots/${bot.id}/device-threads`, { device: desk.id, threadId: bot.threadId, message: "Sort the photos there" }, headers);
    const plan = (headers?: Headers) => api(home, "GET", `device-moves/${bot.id}/plan?deviceId=${desk.id}`, undefined, headers);
    const no = { status: 403, body: { error: expect.stringContaining(NEVER_ON_DESK) } };
    expect([await start(), await plan()]).toEqual([no, no]);
    const person = await signInAsPerson(home.url);
    expect([(await start(person)).status, (await plan(person)).status]).toEqual([201, 200]);
  });

  describe("a thread there that has not begun yet", () => {
    const rowsOnDesk = async (threadId: string): Promise<WireMessage[]> => (await api(desk, "GET", `threads/${threadId}/messages?limit=50`)).body.messages;
    const answeredThere = async (threadId: string) => (await rowsOnDesk(threadId)).some(({ role, kind }) => role === "bot" && kind === "text");
    const deskConfig = async (config: object) => expect((await api(desk, "PATCH", "config", config)).status).toBe(200);
    const threadsAtOnce = (maxConcurrentPerBot: number) => deskConfig({ threads: { maxConcurrentPerBot } });
    const startedByPerson = async (bot: Bot, message: string): Promise<{ threadId: string; state: string }> => {
      const { status, body } = await api(home, "POST", `bots/${bot.id}/device-threads`, { device: desk.id, threadId: bot.threadId, message }, await signInAsPerson(home.url));
      expect(status, JSON.stringify(body)).toBe(201);
      return body;
    };

    it("still starts on Never allow when the person started it and it waited for its turn", async () => {
      const { bot } = (await api(home, "POST", "bots", { name: "Waits in line", greeting: false })).body;
      await setMay("never", desk);
      await threadsAtOnce(1);
      try {
        const first = await threadOnDesk(bot, "Sort the first box");
        const second = await startedByPerson(bot, "Sort the second box");
        expect(second.state).toBe("queued");
        await first.end();
        await soon(() => answeredThere(second.threadId)).toEqual(true);
        expect((await api(desk, "POST", `bots/${bot.id}/interrupt`, { threadId: second.threadId })).status).toBeLessThan(300);
      } finally {
        await threadsAtOnce(4);
      }
    });

    it("does not start when a bot started it and the computer was set to Never allow while it waited", async () => {
      const bot = await scriptedBot("Hands work over");
      await setMode(home.url, "full");
      await setMay("always", desk);
      await threadsAtOnce(1);
      try {
        await askToCall(bot, [
          { name: "start_thread", server: "agents", input: { device: "desktop-d", title: "First box", message: "Hold the first box" }, for: PRESS },
          { name: "start_thread", server: "agents", input: { device: "desktop-d", title: "Next box", message: "Hold the next box" }, for: PRESS },
          { name: "list_threads", server: "agents", input: {}, for: "Hold the", hold: true },
        ]);
        await soon(() => answers().length).toEqual(2);
        const next = /\[thread id: ([\w-]+)\]/.exec(answers()[1]!.text)![1]!;
        await setMay("never", desk);
        await soon(async () => (await rowsOnDesk(next)).some(({ text, tool }) => (tool?.name ?? text)?.includes('The person set desktop-d to "Never allow"'))).toEqual(true);
        expect((await rowsOnDesk(next)).some(({ tool }) => tool?.name === "list_threads")).toBe(false);
      } finally {
        await threadsAtOnce(4);
      }
    });

    it("goes on by itself on Never allow when the person started it: after a restart, and after a wait it set", async () => {
      const bot = await scriptedBot("Own errand"), file = join(scratch, "parcel-is-in");
      await setMay("never", desk);
      writeFileSync(join(scratch, "calls.json"), JSON.stringify([
        { name: "wait_until", server: "agents", input: { label: "the parcel", kind: "file_exists", path: file, follow_up: "Unpack the parcel" }, for: "Watch for the parcel" },
        { name: "list_threads", server: "agents", input: {}, for: "Watch for the parcel", hold: true },
      ]));
      const { threadId } = await startedByPerson(bot, "Watch for the parcel");
      await soon(async () => (await api(desk, "GET", "waits")).body.waits?.some((wait: { threadId: string }) => wait.threadId === threadId)).toEqual(true);
      writeFileSync(join(scratch, "calls.json"), "[]");
      await desk.stop();
      await desk.start();
      await soon(() => answeredThere(threadId)).toEqual(true);

      writeFileSync(file, "");
      const afterTheWait = async () => {
        const rows = await rowsOnDesk(threadId), woken = rows.findIndex(({ role, text }) => role === "user" && text?.includes("[Wait finished: the parcel] Unpack the parcel"));
        return woken < 0 ? rows.map(({ role, kind, text }) => [role, kind, text]) : rows.slice(woken + 1).some(({ role, kind }) => role === "bot" && kind === "text");
      };
      await soon(afterTheWait).toEqual(true);
      expect((await rowsOnDesk(threadId)).some(({ text, tool }) => (tool?.name ?? text)?.includes(NEVER_ON_DESK))).toBe(false);
      await soon(async () => (await api(home, "GET", "devices")).body.devices.find(({ id }: { id: string }) => id === desk.id)?.online).toEqual(true);
    });

    async function startOnFailingEngine(name: string): Promise<{ bot: Bot; threadId: string; failNow(): void }> {
      const { bot } = (await api(home, "POST", "bots", { name, greeting: false })).body;
      expect((await api(home, "PATCH", `bots/${bot.id}`, { modelSelection: { instanceId: "failing", model: "fixture/fails" } })).status).toBe(200);
      const [gate, tried] = [join(scratch, "failure-gate"), join(scratch, "failing.jsonl")];
      for (const file of [gate, tried]) rmSync(file, { force: true });
      writeFileSync(join(scratch, "failure.json"), JSON.stringify({ code: -32603, message: "Internal error", data: { details: "Upstream connection timed out" } }));
      writeFileSync(join(scratch, "calls.json"), "[]");
      const { threadId } = await startedByPerson(bot, `Sort the box of ${name}`);
      await soon(() => lines(tried).some(({ method, cwd }) => method === "session/new" && cwd.includes(threadId))).toEqual(true);
      return { bot, threadId, failNow: () => writeFileSync(gate, "") };
    }

    it("goes on with the backup engine only when the person started it on Never allow, not when that was set since", async () => {
      await deskConfig({ automaticRecovery: { enabled: true, backup: { instanceId: "scripted", model: "claude-sonnet-5" } } });
      try {
        await setMay("never", desk);
        const allowed = await startOnFailingEngine("Kim");
        allowed.failNow();
        await soon(() => answeredThere(allowed.threadId)).toEqual(true);

        await setMay("always", desk);
        const stopped = await startOnFailingEngine("Lou");
        await setMay("never", desk);
        stopped.failNow();
        await soon(async () => (await threadOf(stopped.bot)).some(({ text }) => text?.startsWith("#Sort the box of Lou on desktop-d failed"))).toEqual(true);
        expect(await answeredThere(stopped.threadId)).toBe(false);
      } finally {
        await deskConfig({ automaticRecovery: { enabled: false } });
      }
    });
  });

  it("leaves a bot's commands on the computer it lives on alone, whatever that computer is set to", async () => {
    const bot = await scriptedBot("Quinn");
    await setMay("never", home);
    await askToCall(bot, [runOn("server-a", "echo reached")]);
    await soon(() => answers()).toEqual([{ text: expect.stringMatching(/^Ran on server-a: exit code 0[^]*reached/), failed: false }]);
    await soon(() => isBusy(bot)).toEqual(false);
    expect(await computerCards(bot)).toBe(0);
  });

  it("takes a change only from a person, and keeps it on that computer", async () => {
    const set = (may: string, headers?: Headers) => api(home, "PUT", `computer-use/${desk.id}`, { may }, headers);
    expect(await set("always")).toEqual({ status: 403, body: { error: "Only a person can change what bots may do on a computer." } });
    expect((await set("never", await signInAsPerson(home.url))).body).toEqual({ unavailable: null, may: "never" });
    expect((await api(desk, "GET", `computer-use/${desk.id}`)).body.may).toBe("never");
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
    await setMode(home.url, "supervised");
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
    await setMode(home.url, "supervised");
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
    stopBots(desk, "pressed");
    await soon(() => tools(desk).at(-1)).toEqual("desktop_session_end");
    expect((await attach(report)).error).toBe("The person doesn't let you use that computer now, so no file came from it.");
    await endTurn(bot);
  });

  it("shows no more pictures of a computer from the moment its setting no longer allows it there", async () => {
    const bot = await botOn(desk, "Ivy");
    await setMay("always", desk);
    const mounted = await mountedFor(bot, "Press the button and show me");
    expect(await call(mounted.computer, CLICK)).toEqual(done);
    const headers = await signInAsPerson(home.url);
    const picture = async () => (await api(home, "POST", `bots/${bot.id}/computer-use/picture?threadId=${bot.threadId}`, {}, headers)).body.picture;
    expect(await picture()).toMatch(/^data:image\/jpeg;base64,/);
    await setMay("never", desk);
    const before = asked(desk).length;
    expect(await picture()).toBeNull();
    expect(asked(desk)).toHaveLength(before);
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
    const { routine } = (await api(home, "POST", "routines", { name: "Tidy up", prompt: "Tidy up every day.", botId: daily.id, runOn: "here", enabled: false, schedule: { type: "daily", time: "10:00", weekdays: [1] } })).body;
    const { run } = (await api(home, "POST", `routines/${routine.id}/run`)).body;
    expect((await choose(home, await mountedOn("Tidy up every day."), "server-a")).status).toBe(200);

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

  it("keeps a yes the person gave while that device was offline, and does not ask again once it is back", async () => {
    const bot = await scriptedBot("Patient");
    await askToCall(bot, [runOn("desktop-d", "echo reached")]);
    await openYourComputerCard(home.url, bot.threadId);
    await desk.stop();
    await answerYourComputer(home.url, bot.threadId);
    await answered(bot, 1);
    expect(answers()[0]!.failed).toBe(true);
    await soon(() => isBusy(bot)).toEqual(false);

    await desk.start();
    await soon(async () => (await api(home, "GET", `computer-use/${desk.id}`)).body.may).toEqual("ask");
    await askToCall(bot, [runOn("desktop-d", "echo reached")]);
    await answered(bot, 1);
    expect([answers()[0], await computerCards(bot)]).toEqual([{ text: expect.stringContaining("reached"), failed: false }, 1]);
    await soon(() => isBusy(bot)).toEqual(false);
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
    expect((await api(home, "GET", `computer-use/${desk.id}`)).body).toEqual({ unavailable: "offline", may: null });
    await endTurn(bot);
  });
});
