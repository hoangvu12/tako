import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, beforeEach, expect } from "vite-plus/test";

import type { ComputerMay, ComputerStop } from "../../../packages/shared/computer-use.ts";
import type { WireBot, WireMessage } from "../../../packages/shared/wire.ts";
import { checkerSaysYes } from "./checker-says-yes.ts";
import { removeTempDir } from "./cleanup.ts";
import { launchDumps } from "./launch-dumps.ts";
import { launchLinkedServers, type LinkedServer, type LinkedServers } from "./linked-servers.ts";
import { askMountedComputer } from "./mounted-computer.ts";
import { agentsEnv } from "./mounted-mcp.ts";
import { setMode } from "./permission-mode.ts";
import { soon } from "./scripted-bots.ts";
import { signInAsPerson } from "./your-computer.ts";

const TESTING = dirname(fileURLToPath(import.meta.url));
export const CLICK = { name: "desktop_act", arguments: { command: "click", ref_id: "@s1:e1" } };
export const WAIT = { name: "desktop_observe", arguments: { command: "wait" } };
export const SYSTEM = { win32: "Windows", darwin: "macOS", linux: "Linux" }[process.platform as string];
export const STILL_ASKING = "The person hasn't answered yet whether you may use this computer, so nothing ran. The question is in front of them. Call again to keep waiting.";
const homeOutsideBefore = process.env.TAKO_VERIFY_HOME_OUTSIDE;

export let scratch: string;
let linked: LinkedServers;
export let home: LinkedServer;
export let desk: LinkedServer;

export type Headers = Record<string, string>;
export async function api(server: LinkedServer, method: string, path: string, body?: unknown, headers: Headers = {}): Promise<{ status: number; body: any }> {
  const response = await fetch(`${server.url}/api/${path}`, { method, headers: { "content-type": "application/json", ...headers }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  return { status: response.status, body: await response.json() };
}

export const lines = (file: string): any[] => (existsSync(file) ? readFileSync(file, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line)) : []);
const agentDesktop = (server: LinkedServer, file: string) => join(`${server.dataDir}-home`, ".agent-desktop", file);
const askedFile = (server: LinkedServer) => agentDesktop(server, "asked.jsonl");
export const app = (server: LinkedServer, file: string) => join(server.dataDir, "stand-in-app", file);
export const asked = (server: LinkedServer) => lines(askedFile(server));
export const tools = (server: LinkedServer) => asked(server).map(({ tool, cancelled }) => tool ?? `cancelled ${cancelled}`);
export const shown = (server: LinkedServer) => lines(app(server, "told.jsonl")).filter((told) => !told.state);
export const keptSessions = (server: LinkedServer) => readdirSync(agentDesktop(server, "sessions"));
export const stopBots = (server: LinkedServer, why: ComputerStop) => writeFileSync(app(server, "stop"), why);

export type Bot = Pick<WireBot, "id" | "name" | "color" | "threadId">;
type Computer = Parameters<typeof askMountedComputer>[0];

export async function botHere(name: string): Promise<Bot> {
  const { bot } = (await api(home, "POST", "bots", { name, greeting: false })).body;
  expect((await api(home, "PATCH", `bots/${bot.id}/tasks/${bot.threadId}`, { surface: "local" })).status).toBe(200);
  return bot;
}
export async function botOn(device: LinkedServer, name: string): Promise<Bot> {
  const bot = await botHere(name);
  const choices = join(home.dataDir, "thread-computers.json");
  writeFileSync(choices, JSON.stringify({ ...(existsSync(choices) ? JSON.parse(readFileSync(choices, "utf8")) : {}), [`${bot.id} ${bot.threadId}`]: device.id }));
  return bot;
}
export async function mountedOn(text: string): Promise<Record<string, any>> {
  const mounted = () => launchDumps(scratch).find((dump) => JSON.stringify(dump.prompt).includes(text) && dump.mcpConfig?.mcpServers.agents)?.mcpConfig!.mcpServers;
  await soon(() => Boolean(mounted())).toEqual(true);
  return mounted()!;
}
export async function mountedFor(bot: Bot, text: string): Promise<Record<string, any>> {
  expect((await api(home, "POST", `bots/${bot.id}/messages`, { threadId: bot.threadId, text })).status).toBe(202);
  return mountedOn(text);
}
export async function threadOnDesk(bot: Bot, message: string): Promise<{ mounted: Record<string, any>; end(): Promise<void> }> {
  const { status, body } = await api(home, "POST", `bots/${bot.id}/device-threads`, { device: desk.id, threadId: bot.threadId, message }, await signInAsPerson(home.url));
  expect(status, JSON.stringify(body)).toBe(201);
  const mounted = await mountedOn(message);
  const { TAKO_BOT_ID } = agentsEnv(mounted.agents);
  return { mounted, end: async () => { expect((await api(desk, "POST", `bots/${TAKO_BOT_ID}/interrupt`, { threadId: body.threadId })).status).toBeLessThan(300); } };
}
export const choose = (server: LinkedServer, mounted: Record<string, any>, name: string) => api(server, "POST", "internal/computer/choice", { name }, { authorization: `Bearer ${agentsEnv(mounted.agents).TAKO_COMMS_TOKEN}` });
export const setMay = async (may: ComputerMay, ...servers: LinkedServer[]) => {
  for (const { id } of servers) expect((await api(home, "PUT", `computer-use/${id}`, { may }, await signInAsPerson(home.url))).status).toBe(200);
};
export const NEVER_ON_DESK = 'The person set desktop-d to "Never allow" (Settings > Permissions > Computers), so nothing ran. Don\'t try again while it is set: work on another computer, or ask the person to change it.';
export async function answered(bot: Bot, count: number): Promise<void> {
  const stepCard = async () => (await threadOf(bot)).map(({ card }) => card).find((card) => card?.requestId && !card.computer && !card.answered && !card.dismissed);
  await soon(async () => {
    const card = await stepCard();
    if (card) await api(home, "POST", `threads/${bot.threadId}/respond`, { requestId: card.requestId, behavior: "allow" }, await signInAsPerson(home.url));
    return answers().length;
  }).toEqual(count);
}
export async function withStepsAllowed<Result>(bot: Bot, work: Promise<Result>): Promise<Result> {
  let over = false;
  work.then(() => { over = true; }, () => { over = true; });
  while (!over) {
    const card = (await threadOf(bot)).map(({ card }) => card).find((card) => card?.requestId && !card.computer && !card.answered && !card.dismissed);
    if (card) await api(home, "POST", `threads/${bot.threadId}/respond`, { requestId: card.requestId, behavior: "allow" }, await signInAsPerson(home.url));
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return work;
}
export const READ = "cat /etc/hostname";
export const startThread = (title: string) => ({ name: "start_thread", server: "agents", input: { device: "desktop-d", title, message: "Look at the photos there" }, for: PRESS });
export const openCards = async (bot: Bot) => (await threadOf(bot)).flatMap(({ card }) => card?.requestId && !card.answered && !card.dismissed ? [card.computer ? "computer" : "step"] : []);
export const runCommand = (mounted: Record<string, any>, command: string) => api(home, "POST", "internal/run-command", { device: "desktop-d", command }, { authorization: `Bearer ${agentsEnv(mounted.agents).TAKO_COMMS_TOKEN}` });
export const mayOn = async (server: LinkedServer) => (await api(home, "GET", `computer-use/${server.id}`, undefined, await signInAsPerson(home.url))).body.may;
export const computerCards = async (bot: Bot) => (await threadOf(bot)).filter(({ card }) => card?.computer).length;
export const turn = async (bot: Bot, text: string): Promise<Computer> => (await mountedFor(bot, text)).computer;
export async function endTurn(bot: Bot): Promise<void> {
  expect((await api(home, "POST", `bots/${bot.id}/interrupt`, { threadId: bot.threadId })).status).toBeLessThan(300);
  await soon(() => isBusy(bot)).toEqual(false);
}
export async function call(computer: Computer, tool: { name: string; arguments: object }): Promise<{ text: string; failed: boolean }> {
  const { result, error } = await askMountedComputer(computer, "tools/call", tool);
  if (!result) throw new Error(error);
  return { text: result.content[0].text, failed: result.isError === true };
}
export const done = { text: '{"ok":true,"data":{}}', failed: false };
export const refused = (text: string) => ({ text, failed: true });
export const troubles = async (bot: Bot) => (await threadOf(bot)).flatMap(({ event }) => event?.kind === "computer" ? [event] : []);
export const threadOf = async (bot: Bot): Promise<WireMessage[]> => (await api(home, "GET", `threads/${bot.threadId}/messages?limit=50`)).body.messages;
export const pick = (computer?: string) => ({ name: "select_computer", server: "agents", input: computer === undefined ? {} : { computer } });
export const click = { name: CLICK.name, server: "computer", input: CLICK.arguments };
export const action = (id: string, input: object) => ({ name: "tako_action", server: "agents", input: { action: id, input } });
export const actionOnDesk = (id: string, input: object) => ({ name: "tako_action", server: "agents", input: { action: id, input, device: "desktop-d" } });
export const livingOnDesk = async (name: string): Promise<Bot> => (await api(desk, "POST", "bots", { name, greeting: false })).body.bot;
export async function workFileOf(resident: Bot): Promise<string> {
  const folder = join((await api(desk, "GET", "storage/bot-files")).body.folder, resident.id, resident.threadId), file = join(folder, "draft.txt");
  mkdirSync(folder, { recursive: true });
  writeFileSync(file, "work");
  return file;
}
export const runOn = (device: string, command: string) => ({ name: "run_command", server: "agents", input: { device, command } });
export const answerOf = (text: string) => JSON.parse(text.split("\n")[0]!);
export const clicks = (server: LinkedServer) => tools(server).filter((tool) => tool === "desktop_click").length;
export const isBusy = async (bot: Bot) => ((await api(home, "GET", "bots?messages=0")).body.bots as WireBot[]).find((one) => one.id === bot.id)!.tasks!.find((task) => task.threadId === bot.threadId)!.busy ?? false;
export async function scriptedBot(name: string): Promise<Bot> {
  const { bot } = (await api(home, "POST", "bots", { name, greeting: false })).body;
  expect((await api(home, "PATCH", `bots/${bot.id}`, { modelSelection: { instanceId: "scripted", model: "claude-sonnet-5" } })).status).toBe(200);
  return bot;
}
export const PRESS = "Press the button";
let timesAsked = 0;
export async function askToCall(bot: Bot, calls: ReadonlyArray<{ for?: string; [field: string]: unknown }>): Promise<void> {
  const text = `${PRESS} on my desktop, request ${++timesAsked}.`;
  writeFileSync(join(scratch, "calls.json"), JSON.stringify(calls.map((call) => ({ ...call, for: call.for && call.for !== PRESS ? call.for : text }))));
  rmSync(join(scratch, "results.jsonl"), { force: true });
  expect((await api(home, "POST", `bots/${bot.id}/messages`, { threadId: bot.threadId, text })).status).toBe(202);
}
export const answers = () => lines(join(scratch, "results.jsonl")).map(({ ok, content }) => ({ text: content[0].text, failed: !ok }));
export const using = async (bot: Bot) => (await api(home, "GET", `bots/${bot.id}/computer-use?threadId=${bot.threadId}`)).body.using;

const openSessions = () => {
  const used = tools(desk);
  return used.filter((tool) => tool === "desktop_session_start").length - used.filter((tool) => tool === "desktop_session_end").length;
};
export async function nothingLeftOver(): Promise<void> {
  await setMode(home.url, "full");
  await soon(openSessions).toEqual(0);
  await setMode(home.url, "auto");
  await setMay("ask", home, desk);
  for (const server of linked.servers) for (const file of [askedFile(server), app(server, "told.jsonl")]) rmSync(file, { force: true });
}

export function onYourDevices(): void {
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
  beforeEach(nothingLeftOver);
}
