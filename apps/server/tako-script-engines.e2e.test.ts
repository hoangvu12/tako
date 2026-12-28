import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vite-plus/test";

import { removeTempDir } from "./testing/cleanup.ts";
import { type FakeOpenAIProvider, sseText, startFakeOpenAIProvider } from "./testing/fake-openai-provider.ts";
import { connectMcp, type McpConnection, type McpMount } from "./testing/mounted-mcp.ts";
import { launchRestartableServer, type RestartableServer } from "./testing/restartable-server.ts";

const fake = (name: string) => join(import.meta.dirname, "testing", name);
const root = mkdtempSync(join(tmpdir(), "tako-script-engines-"));
const hold = join(root, "hold"), waitScript = join(root, "wait.sh");
const dumpOf = (id: string) => join(root, `${id}.dump`);
const read = (path: string) => readFileSync(path, "utf8");
const lines = (path: string) => read(path).trim().split("\n").map((line) => JSON.parse(line));
const pairs = (entries: Array<{ name: string; value: string }> = []) => Object.fromEntries(entries.map(({ name, value }) => [name, value]));

function codexMount({ argv, env }: { argv: string[]; env: Record<string, string> }): McpMount {
  const setting = (name: string) => argv.find((arg) => arg.startsWith(`mcp_servers.agents.${name}=`))?.slice(`mcp_servers.agents.${name}=`.length);
  const named = JSON.parse(setting("env_vars") ?? "[]") as string[];
  return { command: JSON.parse(setting("command")!) as string, args: JSON.parse(setting("args") ?? "[]") as string[], env: Object.fromEntries(named.map((name) => [name, env[name]!])) };
}

interface Engine { id: string; name: string; model: string; instance: Record<string, unknown>; mount(): McpMount }

const ENGINES: Engine[] = [
  {
    id: "claude", name: "Claude Code", model: "claude-sonnet-5",
    instance: { driver: "claudeAgent", config: { cli: fake("fake-claude-cli.ts") }, environment: { FAKE_CLAUDE_MODE: "hang", FAKE_CLAUDE_DUMP: dumpOf("claude") } },
    mount: () => JSON.parse(read(dumpOf("claude"))).mcpConfig.mcpServers.agents,
  },
  {
    id: "codex", name: "Codex", model: "fake-model",
    instance: { driver: "codex", config: { cli: fake("fake-codex-app-server.ts") },
      environment: { FAKE_CODEX_COMMAND_FILE: waitScript, FAKE_CODEX_RUN_COMMAND: "1", FAKE_CODEX_DUMP: dumpOf("codex"), FAKE_CODEX_DUMP_TURNS_ONLY: "1" } },
    mount: () => codexMount(JSON.parse(read(dumpOf("codex")))),
  },
  {
    id: "pi", name: "Pi", model: "ollama-cloud/glm-5.2",
    instance: { driver: "piAgent", config: { cli: fake("fake-pi-cli.ts") }, environment: { FAKE_PI_MODE: "command", FAKE_PI_COMMAND_FILE: waitScript, FAKE_PI_DUMP: dumpOf("pi") } },
    mount: () => lines(dumpOf("pi")).findLast((launch) => launch.mcpConfig).mcpConfig.mcpServers.agents,
  },
  {
    id: "acp", name: "an ACP engine", model: "fixture-model",
    instance: { driver: "customAcp", config: { cli: `${JSON.stringify(process.execPath)} --experimental-strip-types ${JSON.stringify(fake("fake-acp-cli.ts"))}` },
      environment: { FAKE_ACP_MODELS: "fixture-model", FAKE_ACP_HOLD_FILE: hold, FAKE_ACP_DUMP: dumpOf("acp") } },
    mount: () => {
      const agents = JSON.parse(read(`${dumpOf("acp")}.mcp.json`)).find((server: { name: string }) => server.name === "agents");
      return { ...agents, env: pairs(agents.env) };
    },
  },
  {
    id: "muse", name: "Muse Code", model: "muse-fake-1.0",
    instance: { driver: "museCode", config: { cli: fake("fake-muse-serve.mjs") },
      environment: { META_API_KEY: "synthetic-fixture-key", FAKE_MUSE_LOG: dumpOf("muse"), FAKE_MUSE_TURN: "hang", FAKE_MUSE_SAVED_NAMES: "[]" } },
    mount: () => lines(dumpOf("muse")).findLast((entry) => entry.method === "session/start").params.config.mcpServers.agents,
  },
];

let server: RestartableServer;
let provider: FakeOpenAIProvider;

async function api(method: string, path: string, body?: unknown): Promise<any> {
  const response = await fetch(server.url + path, { method, headers: { "content-type": "application/json", origin: server.url }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const answer = await response.json();
  expect(response.ok, `${method} ${path}: ${JSON.stringify(answer)}`).toBe(true);
  return answer;
}

async function startTurn(name: string, instanceId: string, model: string): Promise<void> {
  const { bot } = await api("POST", "/api/bots", { name, modelSelection: { instanceId, model } });
  await api("POST", `/api/bots/${bot.id}/messages`, { threadId: bot.threadId, text: "Count the bots." });
}

const SCRIPT_CALL = { title: "Count the bots", script: 'return typeof (await tako("list_bots")).bots[0].id;' };

beforeAll(async () => {
  writeFileSync(hold, "");
  writeFileSync(waitScript, `while [ -f '${hold}' ]; do /bin/sleep 0.05; done`);
  provider = await startFakeOpenAIProvider(({ body }) => {
    const name = body.tools?.map((tool: any) => tool.function.name).find((tool: string) => tool.endsWith("run_tako_script"));
    if (!name || body.messages.some((message: any) => message.role === "tool")) return { stream: sseText("Counted.") };
    const call = { index: 0, id: "count", type: "function", function: { name, arguments: JSON.stringify(SCRIPT_CALL) } };
    return { stream: [`data: ${JSON.stringify({ choices: [{ index: 0, delta: { tool_calls: [call] }, finish_reason: "tool_calls" }] })}\n\n`, "data: [DONE]\n\n"] };
  }, [{ id: "fixture-model" }]);
  server = await launchRestartableServer({ instances: Object.fromEntries(ENGINES.map(({ id, instance }) => [id, instance])) });
  await api("PATCH", "/api/config", { openaiCompat: { key: "synthetic-fixture-key", url: `${provider.origin}/v1`, model: "fixture-model" } });
  await api("POST", "/api/instances/openaiCompat/refresh-models", {});
}, 120_000);

afterAll(async () => {
  rmSync(hold, { force: true });
  await server?.close();
  await provider?.close();
  await removeTempDir(root);
}, 60_000);

it.skipIf(process.platform === "win32").each(ENGINES)("a bot on $name is offered the script tool, and its script runs", async ({ id, name, model, mount }) => {
  await startTurn(name, id, model);
  let connection: McpConnection | undefined;
  await expect.poll(() => { try { connection = connectMcp(mount()); return true; } catch { return false; } }, { timeout: 30_000, message: `${name} got its tools; see ${server.logPath}` }).toBe(true);
  try {
    await connection!.request("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "engine", version: "1" } });
    const { result: list } = await connection!.request("tools/list");
    expect((list!.tools as Array<{ name: string }>).map((tool) => tool.name)).toContain("run_tako_script");
    const { result } = await connection!.request("tools/call", { name: "run_tako_script", arguments: SCRIPT_CALL });
    expect(result!.content![0]!.text).toContain("Returned: string\n");
  } finally {
    await connection!.close();
  }
}, 60_000);

it("a bot on an API model is offered the script tool, and its script runs", async () => {
  await startTurn("API model", "openaiCompat", "fixture-model");
  const answers = () => provider.requests.flatMap(({ body }) => body.messages.filter((message: any) => message.role === "tool").map((message: any) => JSON.stringify(message.content)));
  await expect.poll(() => answers().join("\n"), { timeout: 30_000, message: server.logPath }).toContain("Returned: string");
}, 60_000);
