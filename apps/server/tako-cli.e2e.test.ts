import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";

import { runControlDusk } from "../../scripts/control-dusk.ts";
import type { TraceDetail, TraceList, TraceNode, TraceTool, TraceTurn } from "../../packages/shared/usage-trace.ts";
import { TAKO_COMMAND_TOOL_NAMES } from "./drivers/tako-commands.ts";
import { removeTempDir } from "./testing/cleanup.ts";
import { launchRestartableServer, type RestartableServer } from "./testing/restartable-server.ts";

const TESTING = join(dirname(fileURLToPath(import.meta.url)), "testing");

let root = "";
let server: RestartableServer;
type Bot = { id: string; threadId: string };
let atlas: Bot;
let bea: Bot;
const file = (name: string) => join(root, name);

async function api<T = any>(path: string, init: { method?: string; body?: unknown; token?: string; headers?: Record<string, string> } = {}): Promise<{ status: number; body: T }> {
  const response = await fetch(`${server.url}${path}`, {
    method: init.method ?? (init.body === undefined ? "GET" : "POST"),
    headers: { "content-type": "application/json", ...(init.token ? { authorization: `Bearer ${init.token}` } : {}), ...init.headers },
    ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
  });
  return { status: response.status, body: await response.json().catch(() => null) as T };
}

async function turn(bot: Bot, text: string, commands: string[]): Promise<Array<{ command: string; output: string }>> {
  writeFileSync(file("tool-calls.json"), JSON.stringify(commands.map((command) => ({ name: "Bash", input: { command } }))));
  writeFileSync(file("shell.jsonl"), "");
  await runControlDusk(["send", "--bot", bot.id, "--task", bot.threadId, "--text", text, "--url", server.url]);
  await runControlDusk(["wait", "--bot", bot.id, "--task", bot.threadId, "--timeout", "60", "--url", server.url]);
  return readFileSync(file("shell.jsonl"), "utf8").trim().split("\n").filter(Boolean).map((line) => JSON.parse(line) as { command: string; output: string });
}

const dump = () => JSON.parse(readFileSync(file("claude-dump.json"), "utf8")) as { env: Record<string, string>; systemPrompt: string; mcpConfig: { mcpServers: Record<string, { url?: string; headers?: Record<string, string> }> } };

const turnsOf = (node: TraceNode): TraceTurn[] => node.kind === "turn" ? [node, ...node.children.flatMap(turnsOf)] : [];
const toolsOf = (one: TraceTurn): TraceTool[] => one.children.flatMap((child) =>
  child.kind === "tool" ? [child] : child.kind === "group" ? child.children.filter((inner): inner is TraceTool => inner.kind === "tool") : []);

async function receipts(): Promise<TraceTool[]> {
  const today = new Date().toISOString().slice(0, 10);
  const list = (await api<TraceList>(`/api/usage/traces?from=${today}&to=${today}`)).body;
  const details = await Promise.all(list.roots.map(async (one) => (await api<TraceDetail>(`/api/usage/traces/${encodeURIComponent(one.id)}?at=${one.startedAt}`)).body));
  return details.flatMap((detail) => detail.turns.flatMap(turnsOf).flatMap(toolsOf));
}

describe.skipIf(process.platform === "win32")("the tako command in a bot's shell (TAKO_BOT_CLI=1)", () => {
  beforeAll(async () => {
    root = mkdtempSync(join(tmpdir(), "dusk-tako-cli-"));
    mkdirSync(root, { recursive: true });
    server = await launchRestartableServer({
      env: { TAKO_BOT_CLI: "1" },
      instances: { claude: { driver: "claudeAgent", displayName: "Fixture Claude", config: { cli: join(TESTING, "fake-claude-cli.ts") }, environment: {
        FAKE_CLAUDE_TOOL_CALLS_FILE: file("tool-calls.json"), FAKE_CLAUDE_RUN_BASH: "1", FAKE_CLAUDE_SHELL_LOG: file("shell.jsonl"),
        FAKE_CLAUDE_DUMP: file("claude-dump.json"),
      } } },
    });
    const create = async (name: string): Promise<Bot> => {
      const { bot } = (await api("/api/bots", { body: { name, modelSelection: { instanceId: "claude", model: "claude-sonnet-5" } } })).body;
      expect(bot?.id, server.logPath).toBeTruthy();
      return { id: bot.id, threadId: bot.threadId };
    };
    atlas = await create("Atlas");
    bea = await create("Bea");
  }, 120_000);

  afterAll(async () => {
    await server?.close();
    if (root) await removeTempDir(root);
  }, 60_000);

  it("runs command tools from the shell, refuses the tools that stay, and records the refusal", async () => {
    const [bots, help, refused] = await turn(atlas, "Who is on the team?", [
      "tako list-bots --json", "tako help read-skill", "tako send-message --text hi; echo exit=$?",
    ]);
    expect(bots!.output).toMatch(/^\{/);
    expect((JSON.parse(bots!.output) as { bots: Array<{ id: string }> }).bots.map((bot) => bot.id)).toContain(bea.id);
    expect(help!.output).toContain("--name");
    expect(refused!.output).toContain("send-message is not a tako command: call send_message from your tool list.");
    expect(refused!.output).toContain("exit=3");
    await expect.poll(async () => (await receipts()).find((tool) => tool.name === "send_message" && tool.status === "error")?.error ?? "", { timeout: 20_000 })
      .toContain("tako refused");
  }, 90_000);

  it("lists only what stays a tool over MCP, with the 4 hot ones up front, and tells the bot about tako", async () => {
    await turn(atlas, "Anything new?", []);
    const { mcpConfig, systemPrompt } = dump();
    const agents = mcpConfig.mcpServers.agents!;
    const listed = await fetch(agents.url!, { method: "POST", headers: { "content-type": "application/json", ...agents.headers },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }) }).then((response) => response.json()) as { result: { tools: Array<{ name: string; _meta?: unknown }> } };
    const names = listed.result.tools.map((tool) => tool.name);
    expect(names.filter((name) => TAKO_COMMAND_TOOL_NAMES.has(name))).toEqual([]);
    expect(listed.result.tools.filter((tool) => tool._meta === undefined).map((tool) => tool.name).sort()).toEqual(["request_credential", "send_message", "set_status", "use_secret"]);
    expect(systemPrompt).toContain("`tako help` lists every command");
    const shellToken = readFileSync(dump().env.DUSK_TAKO_FILE!, "utf8").trim();
    expect(shellToken).toMatch(/^[0-9a-f]{48}$/);
    expect(agents.headers!.authorization).not.toContain(shellToken);
  }, 90_000);

  it("gives the shell a new token each turn, no other door, and none once the turn has ended", async () => {
    await turn(atlas, "Warm up", []);
    const before = readFileSync(dump().env.DUSK_TAKO_FILE!, "utf8").trim();
    const [direct] = await turn(atlas, "Check access", [
      `"${process.execPath}" -e 'const token = require("fs").readFileSync(process.env.DUSK_TAKO_FILE, "utf8").trim(); ` +
      `Promise.all(["/api/internal/agents", "/api/internal/mcp-http/agents"].map((path) => fetch(process.env.DUSK_TAKO_URL + path, ` +
      `{ method: path.endsWith("agents") && path.includes("mcp") ? "POST" : "GET", headers: { authorization: "Bearer " + token, "content-type": "application/json" }, ` +
      `body: path.includes("mcp") ? "{}" : undefined }).then((r) => r.status))).then((s) => console.log("status=" + s.join(",")))'`,
    ]);
    expect(direct!.output.trim()).toBe("status=403,401");
    expect(readFileSync(dump().env.DUSK_TAKO_FILE!, "utf8").trim()).not.toBe(before);
    const ended = () => spawnSync("/bin/sh", ["-c", "tako list-bots"], { env: dump().env, encoding: "utf8" });
    await expect.poll(() => ended().status, { timeout: 10_000 }).toBe(4);
    expect(ended().stderr).toContain("this turn has ended");
  }, 90_000);
});
