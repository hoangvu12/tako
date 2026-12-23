import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";

import { recordsBody } from "./records-block.ts";
import { connectMcp, type McpConnection, type McpMount } from "./testing/mounted-mcp.ts";
import { launchRestartableServer, type RestartableServer } from "./testing/restartable-server.ts";
import { startStandInApp, type StandInApp } from "./testing/stand-in-app.ts";

const TESTING = fileURLToPath(new URL("./testing/", import.meta.url));
const LEVELS = ["ask", "full"] as const;
type Level = (typeof LEVELS)[number];
interface Engine { name: string; model: string; instance(dir: string, id: string): Record<string, unknown>; mount(dir: string, id: string): McpMount | undefined }

const gateOf = (dir: string, id: string) => join(dir, `${id}.finish`);
const dumpOf = (dir: string, id: string) => join(dir, `${id}.dump`);
/** A command that keeps the engine's turn open until the test lets it end. */
const holding = (dir: string, id: string) => {
  const file = join(dir, `${id}.sh`);
  writeFileSync(file, `while [ ! -f '${gateOf(dir, id)}' ]; do /bin/sleep 0.05; done`);
  return file;
};

function codexMount(dump: { argv: string[]; env: Record<string, string> }): McpMount | undefined {
  const setting = (name: string) => dump.argv.find((arg) => arg.startsWith(`mcp_servers.duskbot_apps.${name}=`))?.slice(`mcp_servers.duskbot_apps.${name}=`.length);
  const command = setting("command");
  if (!command) return undefined;
  const named = JSON.parse(setting("env_vars") ?? "[]") as string[];
  return { command: JSON.parse(command) as string, args: JSON.parse(setting("args") ?? "[]") as string[], env: Object.fromEntries(named.map((name) => [name, dump.env[name]!])) };
}

const ENGINES: Engine[] = [
  {
    name: "Claude Code", model: "claude-sonnet-5",
    instance: (dir, id) => ({ driver: "claudeAgent", displayName: id, config: { cli: join(TESTING, "fake-claude-cli.ts") },
      environment: { FAKE_CLAUDE_MODE: "slow", FAKE_CLAUDE_SLOW_FINISH_GATE: gateOf(dir, id), FAKE_CLAUDE_DUMP: dumpOf(dir, id) } }),
    mount: (dir, id) => (JSON.parse(readFileSync(dumpOf(dir, id), "utf8")) as { mcpConfig: { mcpServers: Record<string, McpMount> } }).mcpConfig.mcpServers.apps,
  },
  {
    name: "Codex", model: "fake-model",
    instance: (dir, id) => ({ driver: "codex", displayName: id, config: { cli: join(TESTING, "fake-codex-app-server.ts") },
      environment: { FAKE_CODEX_COMMAND_FILE: holding(dir, id), FAKE_CODEX_RUN_COMMAND: "1", FAKE_CODEX_DUMP: dumpOf(dir, id), FAKE_CODEX_DUMP_TURNS_ONLY: "1" } }),
    mount: (dir, id) => codexMount(JSON.parse(readFileSync(dumpOf(dir, id), "utf8")) as Parameters<typeof codexMount>[0]),
  },
  {
    name: "Pi", model: "ollama-cloud/glm-5.2",
    instance: (dir, id) => ({ driver: "piAgent", displayName: id, config: { cli: join(TESTING, "fake-pi-cli.ts") },
      environment: { FAKE_PI_MODE: "command", FAKE_PI_COMMAND_FILE: holding(dir, id), FAKE_PI_DUMP: dumpOf(dir, id) } }),
    mount: (dir, id) => {
      const launches = readFileSync(dumpOf(dir, id), "utf8").trim().split("\n").map((line) => JSON.parse(line) as { mcpConfig: { mcpServers: Record<string, McpMount> } | null });
      return launches.findLast((launch) => launch.mcpConfig)?.mcpConfig?.mcpServers.apps;
    },
  },
];

const idOf = (engine: Engine, level: Level) => `${engine.name.split(" ")[0]!.toLowerCase()}-${level}`;
let app: StandInApp;
let server: RestartableServer;
const bots: Record<string, { id: string; threadId: string }> = {};

async function api(method: string, path: string, body?: unknown): Promise<any> {
  const response = await fetch(server.url + path, { method, headers: { "content-type": "application/json", origin: server.url }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const answer = await response.json();
  if (!response.ok) throw new Error(`${method} ${path}: ${response.status} ${JSON.stringify(answer).slice(0, 400)}`);
  return answer;
}

const rows = async (threadId: string) => (await api("GET", `/api/threads/${threadId}/messages?limit=100`)).messages as any[];
const worked = { failed: false, text: expect.any(String) };
const waiting = (row: any) => row.card?.requestId && !row.card.answered;

const busy = async (threadId: string): Promise<boolean> =>
  (await api("GET", "/api/bots")).bots.flatMap((bot: any) => bot.tasks).find((task: any) => task.threadId === threadId)?.busy ?? false;

const statusOf = async (runId: string): Promise<string | undefined> =>
  (await api("GET", "/api/routines")).runs.find((run: any) => run.id === runId)?.status;

/** The AI of a turn that runs now: it holds the tools its engine was given. */
async function ai(engine: Engine, id: string, running: () => Promise<boolean>): Promise<{ tools: string[]; use(name: string, args: Record<string, unknown>): Promise<{ failed: boolean; text: string }>; close(): Promise<void> }> {
  let mount: McpMount | undefined, connection: McpConnection | undefined, tools: string[] = [];
  await expect.poll(async () => {
    if (!await running()) return false;
    try { mount = engine.mount(server.dataDir, id); } catch { return false; }
    if (!mount) return false;
    connection = connectMcp(mount);
    await connection.request("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "engine", version: "1" } });
    tools = ((await connection.request("tools/list")).result?.tools as { name: string }[] | undefined ?? []).map((tool) => tool.name);
    if (!tools.length) await connection.close();
    return tools.length > 0;
  }, { timeout: 25_000, interval: 200, message: `${id} got its tools; see ${server.logPath}` }).toBe(true);
  return {
    tools, close: () => connection!.close(),
    async use(name, args) {
      const { result, error } = await connection!.request("tools/call", { name, arguments: args });
      if (error) throw new Error(error.message);
      return { failed: result!.isError === true, text: result!.content![0]!.text! };
    },
  };
}

async function finishTurn(id: string, threadId: string): Promise<void> {
  writeFileSync(gateOf(server.dataDir, id), "");
  await expect.poll(() => busy(threadId), { timeout: 25_000 }).toBe(false);
  rmSync(gateOf(server.dataDir, id));
}

async function answerCard(threadId: string, behavior: "allow" | "deny"): Promise<any> {
  let card: any;
  await expect.poll(async () => { card = (await rows(threadId)).findLast(waiting); return Boolean(card); }, { timeout: 15_000 }).toBe(true);
  await api("POST", `/api/threads/${threadId}/respond`, { requestId: card.card.requestId, behavior });
  return card.card;
}

beforeAll(async () => {
  app = await startStandInApp();
  server = await launchRestartableServer({ env: { DUSK_APP_CATALOG_DIR: app.catalogDir } });
  await server.stop();
  const configFile = join(server.dataDir, "config.json"), config = JSON.parse(readFileSync(configFile, "utf8"));
  for (const engine of ENGINES) for (const level of LEVELS) config.instances[idOf(engine, level)] = engine.instance(server.dataDir, idOf(engine, level));
  writeFileSync(configFile, JSON.stringify(config));
  await server.start();
  for (const engine of ENGINES) for (const level of LEVELS) {
    const { bot } = await api("POST", "/api/bots", { name: `${engine.name} ${level}`, modelSelection: { instanceId: idOf(engine, level), model: engine.model } });
    bots[idOf(engine, level)] = { id: bot.id, threadId: bot.threadId };
  }
  // Only the desktop app can grant Full access, so it is put on the record while the server is down.
  await server.stop();
  const botsFile = join(server.dataDir, "bots.json"), saved = JSON.parse(readFileSync(botsFile, "utf8")) as any[];
  for (const [id, { id: botId }] of Object.entries(bots)) {
    const record = saved.find((row) => row.id === botId), approvalMode = id.endsWith("full") ? "full" : "ask";
    for (const target of [record, ...record.tasks]) Object.assign(target, { approvalMode, autoApprove: false });
  }
  writeFileSync(botsFile, JSON.stringify(saved));
  await server.start();
}, 120_000);

afterAll(async () => {
  await server?.close();
  await app?.close();
});

describe("a bot and its connected apps, on every engine", () => {
  it("asks for an app, goes on by itself once it is connected, then finds, reads and runs an action", async () => {
    const started = await Promise.all(ENGINES.map(async (engine) => {
      const id = idOf(engine, "ask"), { id: botId, threadId } = bots[id]!;
      await api("POST", `/api/bots/${botId}/messages`, { threadId, text: "Add the launch to my notes" });
      const first = await ai(engine, id, () => busy(threadId));
      expect(first.tools).toEqual(["find_app_actions", "read_app_action", "run_app_action", "connect_apps"]);
      const [found] = JSON.parse((await first.use("find_app_actions", { query: "add a note" })).text);
      expect(found).toMatchObject({ app: "stand-in", action: "add_note", effect: "write", connected: false });
      expect((await first.use("run_app_action", { app: "stand-in", action: "add_note", input: { text: "too early" } })).failed).toBe(true);
      expect(await first.use("connect_apps", { apps: [{ app: "stand-in" }] }), id).toEqual(worked);
      await first.close();
      await finishTurn(id, threadId);
      const card = (await rows(threadId)).findLast((row) => row.kind === "connector");
      expect(card.connector).toMatchObject({ slug: "stand-in", label: "Stand-in", status: "required" });
      return { engine, id, threadId };
    }));
    expect(app.notes.map((note) => note.text)).toEqual(["First note"]);

    await api("POST", "/api/connectors/apps/stand-in/key", { values: app.key });
    await Promise.all(started.map(async ({ engine, id, threadId }) => {
      const next = await ai(engine, id, () => busy(threadId));
      const about = JSON.parse((await next.use("read_app_action", { app: "stand-in", action: "add_note" })).text);
      expect(about.input).toMatchObject({ properties: { text: expect.anything() }, required: ["text"] });
      const read = await next.use("run_app_action", { app: "stand-in", action: "list_notes", input: {} });
      expect(JSON.parse(recordsBody(read.text))[0]).toEqual({ id: "1", text: "First note" });
      const adding = next.use("run_app_action", { app: "stand-in", action: "add_note", input: { text: `Launch, from ${engine.name}` } });
      expect(await answerCard(threadId, "allow")).toMatchObject({ title: "Approval needed", appAction: { app: "Stand-in", action: "Add note" } });
      expect(await adding).toEqual(worked);
      const deleting = next.use("run_app_action", { app: "stand-in", action: "delete_note", input: { id: "1" } });
      await answerCard(threadId, "deny");
      expect((await deleting).failed).toBe(true);
      await next.close();
      await finishTurn(id, threadId);
      expect((await rows(threadId)).findLast((row) => row.kind === "connector").connector.status).toBe("connected");
    }));
    expect(app.notes.map((note) => note.text).toSorted()).toEqual(["First note", ...ENGINES.map((engine) => `Launch, from ${engine.name}`)].toSorted());
  }, 120_000);

  it("at Full access a change runs, and a direct API call that isn't a read still waits for the person", async () => {
    const before = app.notes.length;
    await Promise.all(ENGINES.map(async (engine) => {
      const id = idOf(engine, "full"), { id: botId, threadId } = bots[id]!;
      await api("POST", `/api/bots/${botId}/messages`, { threadId, text: "Note the launch" });
      const now = await ai(engine, id, () => busy(threadId));
      expect(await now.use("run_app_action", { app: "stand-in", action: "add_note", input: { text: "At Full access" } }), id).toEqual(worked);
      expect((await rows(threadId)).filter((row) => row.card)).toEqual([]);
      const direct = now.use("run_app_action", { app: "stand-in", action: "custom_api_call", input: { method: "POST", path: "/notes", body: { text: "Directly" } } });
      expect((await answerCard(threadId, "deny")).appAction).toMatchObject({ app: "Stand-in", target: "/notes" });
      expect((await direct).failed).toBe(true);
      expect(await now.use("run_app_action", { app: "stand-in", action: "custom_api_call", input: { method: "GET", path: "/notes" } }), id).toEqual(worked);
      await now.close();
      await finishTurn(id, threadId);
    }));
    expect(app.notes.slice(before).map((note) => note.text)).toEqual(ENGINES.map(() => "At Full access"));
  }, 90_000);

  it("a test run of a routine reads and changes nothing", async () => {
    const before = app.notes.length;
    await Promise.all(ENGINES.map(async (engine) => {
      const id = idOf(engine, "full"), { id: botId } = bots[id]!;
      const { routine } = await api("POST", "/api/routines", { name: `Notes ${id}`, prompt: "Tidy the notes", botId, schedule: { type: "interval", everyMinutes: 1440, anchorAt: Date.now() + 86_400_000 } });
      rmSync(dumpOf(server.dataDir, id));
      const { run } = await api("POST", `/api/routines/${routine.id}/run?test=1`);
      expect(run.dryRun).toBe(true);
      const now = await ai(engine, id, async () => (await statusOf(run.id)) === "running");
      expect(await now.use("run_app_action", { app: "stand-in", action: "list_notes", input: {} }), id).toEqual(worked);
      for (const [action, input] of [["add_note", { text: "From a test run" }], ["delete_note", { id: "1" }], ["custom_api_call", { method: "DELETE", path: "/notes/1" }]] as const) {
        expect(await now.use("run_app_action", { app: "stand-in", action, input })).toMatchObject({ failed: true, text: expect.stringContaining("test run") });
      }
      await now.close();
      writeFileSync(gateOf(server.dataDir, id), "");
      await expect.poll(() => statusOf(run.id), { timeout: 30_000 }).toBe("completed");
    }));
    expect(app.notes).toHaveLength(before);
  }, 90_000);
});
