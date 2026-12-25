import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { connect } from "node:net";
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
const keepToken = (into: string) => `"${process.execPath}" -e 'require("fs").copyFileSync(process.env.DUSK_TAKO_FILE, process.argv[1])' "${into}"`;

type Bot = { id: string; threadId: string };
type Dump = { env: Record<string, string>; settings: { env: Record<string, string> }; systemPrompt: string; askSocket: string; mcpConfig: { mcpServers: Record<string, { url?: string; headers?: Record<string, string> }> } };
type ToolList = { result: { tools: Array<{ name: string; _meta?: unknown }> } };

const turnsOf = (node: TraceNode): TraceTurn[] => node.kind === "turn" ? [node, ...node.children.flatMap(turnsOf)] : [];
const toolsOf = (one: TraceTurn): TraceTool[] => one.children.flatMap((child) =>
  child.kind === "tool" ? [child] : child.kind === "group" ? child.children.filter((inner): inner is TraceTool => inner.kind === "tool") : []);

function fixture(env: NodeJS.ProcessEnv) {
  let root = "";
  let server: RestartableServer;
  const file = (name: string) => join(root, name);
  const engine = (extra: Record<string, string>) => ({ driver: "claudeAgent", displayName: "Fixture Claude", config: { cli: join(TESTING, "fake-claude-cli.ts") }, environment: extra });

  async function api<T = any>(path: string, init: { method?: string; body?: unknown } = {}): Promise<{ status: number; body: T }> {
    const response = await fetch(`${server.url}${path}`, {
      method: init.method ?? (init.body === undefined ? "GET" : "POST"),
      headers: { "content-type": "application/json", origin: server.url },
      ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
    });
    return { status: response.status, body: await response.json().catch(() => null) as T };
  }

  const dumpOf = (name: string) => JSON.parse(readFileSync(file(name), "utf8")) as Dump;

  async function startOn(bot: Bot, approvalMode: string, dumpName: string): Promise<void> {
    const patched = await api(`/api/bots/${bot.id}`, { method: "PATCH", body: { approvalMode } });
    expect(patched.status, JSON.stringify(patched.body)).toBe(200);
    rmSync(file(dumpName), { force: true });
    expect((await api(`/api/bots/${bot.id}/messages`, { body: { threadId: bot.threadId, text: "Hold on." } })).status).toBe(202);
  }

  return {
    file, api,
    get server() { return server; },
    dump: () => dumpOf("claude-dump.json"),
    async start() {
      root = mkdtempSync(join(tmpdir(), "dusk-tako-cli-"));
      server = await launchRestartableServer({
        env,
        instances: {
          claude: engine({ FAKE_CLAUDE_TOOL_CALLS_FILE: file("tool-calls.json"), FAKE_CLAUDE_RUN_BASH: "1", FAKE_CLAUDE_SHELL_LOG: file("shell.jsonl"), FAKE_CLAUDE_TOOL_RESULTS: file("results.jsonl"), FAKE_CLAUDE_DUMP: file("claude-dump.json") }),
          hold: engine({ FAKE_CLAUDE_MODE: "hang", FAKE_CLAUDE_DUMP: file("hold-dump.json") }),
          codex: { driver: "codex", config: { cli: join(TESTING, "fake-codex-app-server.ts") }, environment: {
            FAKE_CODEX_MODE: "approval", FAKE_CODEX_DUMP: file("codex-dump.json"),
            FAKE_CODEX_APPROVAL_REQUEST: JSON.stringify({ method: "execCommandApproval", params: { command: "tako list-bots" } }),
          } },
        },
      });
    },
    async close() {
      await server?.close();
      if (root) await removeTempDir(root);
    },
    async create(name: string, instanceId = "claude", model = "claude-sonnet-5"): Promise<Bot> {
      const { bot } = (await api("/api/bots", { body: { name, modelSelection: { instanceId, model } } })).body;
      expect(bot?.id, server.logPath).toBeTruthy();
      return { id: bot.id, threadId: bot.threadId };
    },
    async turn(bot: Bot, text: string, commands: string[]): Promise<Array<{ command: string; output: string }>> {
      writeFileSync(file("tool-calls.json"), JSON.stringify(commands.map((command) => ({ name: "Bash", input: { command } }))));
      writeFileSync(file("shell.jsonl"), "");
      await runControlDusk(["send", "--bot", bot.id, "--task", bot.threadId, "--text", text, "--url", server.url]);
      await runControlDusk(["wait", "--bot", bot.id, "--task", bot.threadId, "--timeout", "60", "--url", server.url]);
      return readFileSync(file("shell.jsonl"), "utf8").trim().split("\n").filter(Boolean).map((line) => JSON.parse(line) as { command: string; output: string });
    },
    async script(bot: Bot, script: string): Promise<{ ok: boolean; text: string }> {
      writeFileSync(file("tool-calls.json"), JSON.stringify([{ server: "agents", name: "run_tako_script", input: { script } }]));
      rmSync(file("results.jsonl"), { force: true });
      await runControlDusk(["send", "--bot", bot.id, "--task", bot.threadId, "--text", "Run it.", "--url", server.url]);
      await expect.poll(() => existsSync(file("results.jsonl")), { timeout: 30_000 }).toBe(true);
      const { ok, content } = JSON.parse(readFileSync(file("results.jsonl"), "utf8")) as { ok: boolean; content: Array<{ text: string }> | string };
      return { ok, text: typeof content === "string" ? content : content.map((part) => part.text).join("\n") };
    },
    async listed(): Promise<ToolList["result"]["tools"]> {
      const agents = dumpOf("claude-dump.json").mcpConfig.mcpServers.agents!;
      const answer = await fetch(agents.url!, { method: "POST", headers: { "content-type": "application/json", ...agents.headers },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }) });
      return (await answer.json() as ToolList).result.tools;
    },
    async receipts(): Promise<TraceTool[]> {
      const today = new Date().toISOString().slice(0, 10);
      const list = (await api<TraceList>(`/api/usage/traces?from=${today}&to=${today}`)).body;
      const details = await Promise.all(list.roots.map(async (one) => (await api<TraceDetail>(`/api/usage/traces/${encodeURIComponent(one.id)}?at=${one.startedAt}`)).body));
      return details.flatMap((detail) => detail.turns.flatMap(turnsOf).flatMap(toolsOf));
    },
    async holdTurn(bot: Bot): Promise<void> {
      await startOn(bot, "ask", "hold-dump.json");
      await expect.poll(() => existsSync(file("hold-dump.json")), { timeout: 15_000 }).toBe(true);
    },
    async putOnCustom(bot: Bot): Promise<void> {
      await server.stop();
      const path = join(server.dataDir, "bots.json");
      const saved = JSON.parse(readFileSync(path, "utf8"));
      const record = (Array.isArray(saved) ? saved : saved.bots).find((one: { id: string }) => one.id === bot.id);
      for (const holder of [record, ...(record.tasks ?? [])]) Object.assign(holder, { approvalMode: "custom", autoApprove: false });
      writeFileSync(path, JSON.stringify(saved));
      await server.start();
    },
    async codexAsks(bot: Bot, approvalMode: string): Promise<"allowed" | "asked"> {
      await startOn(bot, approvalMode, "codex-dump.json");
      const answered = () => existsSync(file("codex-dump.json")) && JSON.parse(readFileSync(file("codex-dump.json"), "utf8")).decision !== null;
      const card = async () => ((await api(`/api/threads/${bot.threadId}/messages?limit=100`)).body.messages as Array<{ card?: { requestId?: string } }>)
        .some((message) => message.card?.requestId !== undefined);
      await expect.poll(async () => answered() || await card(), { timeout: 15_000 }).toBe(true);
      const outcome = answered() ? "allowed" : "asked";
      await api(`/api/bots/${bot.id}/interrupt`, { body: { threadId: bot.threadId } });
      return outcome;
    },
    async asksFor(bot: Bot, approvalMode: string, command: string): Promise<"allowed" | "asked"> {
      await startOn(bot, approvalMode, "hold-dump.json");
      await expect.poll(() => existsSync(file("hold-dump.json")), { timeout: 15_000 }).toBe(true);
      const socket = connect(dumpOf("hold-dump.json").askSocket);
      await new Promise<void>((resolve, reject) => { socket.once("connect", resolve); socket.once("error", reject); });
      const id = randomUUID();
      let answered = false;
      socket.on("data", () => { answered = true; });
      socket.write(JSON.stringify({ t: "ask", id, tool: "Bash", input: { command } }) + "\n");
      const card = async () => ((await api(`/api/threads/${bot.threadId}/messages?limit=100`)).body.messages as Array<{ card?: { requestId?: string } }>)
        .some((message) => message.card?.requestId === id);
      await expect.poll(async () => answered || await card(), { timeout: 15_000 }).toBe(true);
      const outcome = answered ? "allowed" : "asked";
      socket.destroy();
      await api(`/api/bots/${bot.id}/interrupt`, { body: { threadId: bot.threadId } });
      return outcome;
    },
  };
}

describe.skipIf(process.platform === "win32")("the tako command in a bot's shell (TAKO_BOT_CLI=1)", () => {
  const armB = fixture({ TAKO_BOT_CLI: "1" });
  let atlas: Bot;
  let bea: Bot;

  beforeAll(async () => {
    await armB.start();
    atlas = await armB.create("Atlas");
    bea = await armB.create("Bea");
  }, 120_000);

  afterAll(() => armB.close(), 60_000);

  it("runs command tools from the shell, refuses the tools that stay, and records the refusal", async () => {
    const [bots, help, refused] = await armB.turn(atlas, "Who is on the team?", [
      "tako list-bots --json", "tako help read-skill", "tako send-message --text hi; echo exit=$?",
    ]);
    expect(bots!.output).toMatch(/^\{/);
    expect((JSON.parse(bots!.output) as { bots: Array<{ id: string }> }).bots.map((bot) => bot.id)).toContain(bea.id);
    expect(help!.output).toContain("--name");
    expect(refused!.output).toContain("send-message is not a tako command: call send_message from your tool list.");
    expect(refused!.output).toContain("exit=3");
    await expect.poll(async () => (await armB.receipts()).find((tool) => tool.name === "send_message" && tool.status === "error")?.error ?? "", { timeout: 20_000 })
      .toContain("tako refused");
  }, 90_000);

  it("lists only what stays a tool over MCP, with the 4 hot ones up front, and tells the bot about tako", async () => {
    await armB.turn(atlas, "Anything new?", [keepToken(armB.file("token-listed"))]);
    const token = readFileSync(armB.file("token-listed"), "utf8").trim();
    const { mcpConfig, systemPrompt } = armB.dump();
    const agents = mcpConfig.mcpServers.agents!;
    const listed = await fetch(agents.url!, { method: "POST", headers: { "content-type": "application/json", ...agents.headers },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }) }).then((response) => response.json()) as ToolList;
    const names = listed.result.tools.map((tool) => tool.name);
    expect(names.filter((name) => TAKO_COMMAND_TOOL_NAMES.has(name))).toEqual([]);
    expect(listed.result.tools.filter((tool) => tool._meta === undefined).map((tool) => tool.name).sort()).toEqual(["request_credential", "send_message", "set_status", "use_secret"]);
    expect(systemPrompt).toContain("`tako help` lists every command");
    expect(token).toMatch(/^[0-9a-f]{48}$/);
    expect(agents.headers!.authorization).not.toContain(token);
  }, 90_000);

  it("writes a new token each turn, keeps none between turns, and gives the token no other door", async () => {
    await armB.turn(atlas, "Warm up", [keepToken(armB.file("token-first"))]);
    const tokenFile = armB.dump().env.DUSK_TAKO_FILE!;
    await expect.poll(() => existsSync(tokenFile), { timeout: 10_000 }).toBe(false);
    const [direct] = await armB.turn(atlas, "Check access", [
      `"${process.execPath}" -e 'const token = require("fs").readFileSync(process.env.DUSK_TAKO_FILE, "utf8").trim(); ` +
      `Promise.all(["/api/internal/agents", "/api/internal/mcp-http/agents"].map((path) => fetch(process.env.DUSK_TAKO_URL + path, ` +
      `{ method: path.endsWith("agents") && path.includes("mcp") ? "POST" : "GET", headers: { authorization: "Bearer " + token, "content-type": "application/json" }, ` +
      `body: path.includes("mcp") ? "{}" : undefined }).then((r) => r.status))).then((s) => console.log("status=" + s.join(",")))'`,
      keepToken(armB.file("token-second")),
    ]);
    expect(direct!.output.trim()).toBe("status=403,401");
    const first = readFileSync(armB.file("token-first"), "utf8").trim();
    const second = readFileSync(armB.file("token-second"), "utf8").trim();
    expect(second).toMatch(/^[0-9a-f]{48}$/);
    expect(second).not.toBe(first);
    await expect.poll(() => existsSync(tokenFile), { timeout: 10_000 }).toBe(false);
    const old = spawnSync("/bin/sh", ["-c", "tako list-bots"], { env: { ...armB.dump().env, DUSK_TAKO_FILE: armB.file("token-first") }, encoding: "utf8" });
    expect(old.status).toBe(4);
    expect(old.stderr).toContain("this turn has ended");
  }, 90_000);

  it("leaves no token file behind when the server stops mid-turn, and starts with tako-secret in place of dusk-secret", async () => {
    const held = await armB.create("Hal", "hold");
    await armB.holdTurn(held);
    const tokenFile = JSON.parse(readFileSync(armB.file("hold-dump.json"), "utf8")).env.DUSK_TAKO_FILE as string;
    expect(existsSync(tokenFile)).toBe(true);
    await armB.server.stop();
    const left = existsSync(tokenFile);
    const commands = join(armB.server.dataDir, "secret-run-bin");
    writeFileSync(join(commands, "dusk-secret"), "#!/bin/sh\n");
    await armB.server.start();
    expect(left).toBe(false);
    expect(existsSync(join(commands, "dusk-secret"))).toBe(false);
    expect(existsSync(join(commands, "tako-secret"))).toBe(true);
  }, 90_000);

  it("grants a tako read exactly as it grants a tool read: unasked on Ask, asked on Custom", async () => {
    const cleo = await armB.create("Cleo", "hold");
    expect(await armB.asksFor(cleo, "ask", "tako list-bots")).toBe("allowed");
    expect(await armB.asksFor(cleo, "ask", "tako trigger --action create")).toBe("asked");
    expect(await armB.codexAsks(await armB.create("Dex", "codex", "gpt-fake-default"), "ask")).toBe("allowed");
    const eve = await armB.create("Eve", "codex", "gpt-fake-default");
    await armB.putOnCustom(eve);
    expect(await armB.codexAsks(eve, "custom")).toBe("asked");
  }, 120_000);

  it("keeps every tool on MCP and gives no tako command to a read-and-draft run", async () => {
    writeFileSync(armB.file("tool-calls.json"), "[]");
    const { routine } = (await armB.api("/api/routines", { body: { name: "Quiet look", prompt: "Look around.", botId: atlas.id, enabled: false, access: "read-and-draft",
      schedule: { type: "interval", everyMinutes: 60, anchorAt: Date.now() + 3_600_000 } } })).body;
    expect(routine?.access).toBe("read-and-draft");
    const { run } = (await armB.api(`/api/routines/${routine.id}/run`, { body: {} })).body;
    await expect.poll(async () => (await armB.api("/api/routines")).body.runs.find((one: { id: string }) => one.id === run.id)?.status, { timeout: 30_000 }).toBe("completed");
    const { env, mcpConfig, systemPrompt } = armB.dump();
    expect(env.DUSK_TAKO_FILE).toBeUndefined();
    expect(systemPrompt).not.toContain("`tako help`");
    const agents = mcpConfig.mcpServers.agents!;
    const listed = await fetch(agents.url!, { method: "POST", headers: { "content-type": "application/json", ...agents.headers },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }) }).then((response) => response.json()) as ToolList;
    expect(listed.result.tools.map((tool) => tool.name)).toContain("session_search");
  }, 90_000);
});

describe.skipIf(process.platform === "win32")("the switches beside TAKO_BOT_CLI", () => {
  const server = fixture({ TAKO_BOT_CLI: "1", TAKO_BOT_CLI_KEEP_TOOLS: "1", TAKO_BOT_CODE_MODE: "1" });

  beforeAll(() => server.start(), 120_000);
  afterAll(() => server.close(), 60_000);

  it("runs tako while every tool stays on MCP, and switches on Claude Code's Code Mode", async () => {
    const [bots, guide] = await server.turn(await server.create("Atlas"), "Who is on the team?", ["tako list-bots --json", "tako read-skill --name tako"]);
    expect(bots!.output).toMatch(/^\{/);
    expect(guide!.output).toContain("Every command here is also one of your tools");
    const { mcpConfig, settings, systemPrompt } = server.dump();
    expect(systemPrompt).toContain("most of the Tako app's tools also run in your own shell");
    expect(systemPrompt).not.toContain("tools not in your tool list");
    const agents = mcpConfig.mcpServers.agents!;
    const listed = await fetch(agents.url!, { method: "POST", headers: { "content-type": "application/json", ...agents.headers },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }) }).then((response) => response.json()) as ToolList;
    expect(listed.result.tools.map((tool) => tool.name)).toEqual(expect.arrayContaining(["list_bots", "trigger_info", "session_search", "send_message"]));
    expect(settings.env.CLAUDE_CODE_EXPERIMENTAL_CODE_MODE).toBe("1");
  }, 90_000);

  it("prints a listed document's data with --json, and the whole of one too long for a tool answer", async () => {
    const [printed] = await server.turn(await server.create("Bea"), "Keep the log.", [
      `tako create-document --title Log --kind markdown --content "$("${process.execPath}" -e 'console.log("tide ".repeat(6000) + "last line")')" > /dev/null; ` +
      `id=$(tako list-documents --json | "${process.execPath}" -e 'console.log(JSON.parse(require("fs").readFileSync(0, "utf8")).documents[0].id)'); tako list-documents --id "$id"`,
    ]);
    expect(printed!.output.length).toBeGreaterThan(30_000);
    expect(printed!.output.trim().slice(-9)).toBe("last line");
  }, 90_000);
});

describe.skipIf(process.platform === "win32")("a script that calls Tako's tools (TAKO_BOT_SCRIPT=1)", () => {
  const server = fixture({ TAKO_BOT_SCRIPT: "1" });

  beforeAll(() => server.start(), 120_000);
  afterAll(() => server.close(), 60_000);

  it("returns what two tools answered, leaves a receipt for each, and keeps every tool beside it", async () => {
    const atlas = await server.create("Atlas");
    const bea = await server.create("Bea");
    const { ok, text } = await server.script(atlas, `
      const { bots } = await tako("list_bots");
      const bea = bots.find((bot) => bot.name === "Bea");
      return { id: bea.id, settings: await tako("get_bot", { bot: bea.id }) };`);
    expect(ok, text).toBe(true);
    const returned = JSON.parse(/^Returned: (.*)$/m.exec(text)![1]!) as { id: string; settings: string };
    expect(returned.id).toBe(bea.id);
    expect(returned.settings).toContain("Bea");
    expect(text).toContain("2 steps ran.");
    await expect.poll(async () => (await server.receipts()).filter((tool) => tool.status === "ok").map((tool) => tool.name).sort(), { timeout: 20_000 })
      .toEqual(["get_bot", "list_bots", "run_tako_script"]);
    const listed = await server.listed();
    expect(listed.map((tool) => tool.name)).toEqual(expect.arrayContaining(["list_bots", "get_bot", "trigger", "send_message"]));
    expect(listed.find((tool) => tool.name === "run_tako_script")).not.toHaveProperty("_meta");
  }, 90_000);

  it("gets data, not text, from the lookups that list things", async () => {
    const { ok, text } = await server.script(await server.create("Finn"), `
      await tako("create_document", { title: "Log", kind: "markdown", content: "High tide" });
      await tako("create_tracked_tasks", { tasks: [{ title: "Check the tide", body: "Every morning" }] });
      const { documents } = await tako("list_documents");
      return {
        document: (await tako("list_documents", { id: documents[0].id })).document.content,
        task: (await tako("list_tracked_tasks")).open[0].title,
        device: (await tako("list_devices")).devices[0].self,
        engine: (await tako("list_engines")).engines.some((engine) => engine.id === "claude"),
        lists: await Promise.all([["list_waits", "waits"], ["usage_limits", "accounts"], ["assignment_status", "jobs"], ["list_team_library", "bots"], ["trigger_info", "triggers"], ["skills_list", "skills"]]
          .map(async ([tool, key]) => Array.isArray((await tako(tool))[key]))),
        jobs: (await tako("background_job", { action: "list" })).jobs,
      };`);
    expect(ok, text).toBe(true);
    expect(JSON.parse(/^Returned: (.*)$/m.exec(text)![1]!)).toEqual({ document: "High tide", task: "Check the tide", device: true, engine: true, lists: [true, true, true, true, true, true], jobs: [] });
  }, 90_000);

  it("ends at a tool that stays a direct call, even when the script catches errors", async () => {
    const { ok, text } = await server.script(await server.create("Cleo"), `for (;;) { try { await tako("send_message", { message: "hi" }); } catch {} }`);
    expect(ok).toBe(false);
    expect(text).toContain("call send_message from your tool list.\nSteps:\n1. tako send_message: refused");
    await expect.poll(async () => (await server.receipts()).find((tool) => tool.name === "send_message")?.error ?? "", { timeout: 20_000 }).toContain("tako refused");
  }, 90_000);

  it("ends at a call that waits for the person's approval, with its card in the chat and nothing after it run", async () => {
    const dana = await server.create("Dana");
    expect((await server.api(`/api/bots/${dana.id}`, { method: "PATCH", body: { approvalMode: "ask" } })).status).toBe(200);
    const { ok, text } = await server.script(dana, `
      await tako("background_job", { action: "start", label: "Shelves", command: "sleep 30" });
      await tako("create_document", { title: "After", content: "Too late" });`);
    expect(ok).toBe(false);
    expect(text).toContain("A card now asks the person");
    expect(text).toContain("Steps:\n1. tako background_job: refused");
    expect(text).not.toContain("create_document");
    const { messages } = (await server.api(`/api/threads/${dana.threadId}/messages?limit=100`)).body as { messages: Array<{ card?: { tool?: string; answered?: string } }> };
    expect(messages.filter((message) => message.card?.tool === "background_job" && !message.card.answered)).toHaveLength(1);
  }, 90_000);

  it("refuses a tool the person took from the bot", async () => {
    const eve = await server.create("Eve");
    expect((await server.api(`/api/bots/${eve.id}`, { method: "PATCH", body: { toolScope: { deny: ["mcp:agents:get_bot"] } } })).status).toBe(200);
    const { ok, text } = await server.script(eve, `await tako("list_bots"); await tako("get_bot", { bot: "${eve.id}" });`);
    expect(ok).toBe(false);
    expect(text).toContain("get-bot is not available in this conversation.");
    expect(text).toContain("1. tako list_bots: done\n2. tako get_bot: refused");
  }, 90_000);
});

describe.skipIf(process.platform === "win32")("a bot's shell without TAKO_BOT_CLI", () => {
  const armA = fixture({});

  beforeAll(() => armA.start(), 120_000);
  afterAll(() => armA.close(), 60_000);

  it("has no tako command and asks before a tako line", async () => {
    const atlas = await armA.create("Atlas");
    const [ran] = await armA.turn(atlas, "Who is on the team?", ["tako list-bots; echo exit=$?"]);
    expect(ran!.output).toContain("exit=127");
    expect(armA.dump().env.DUSK_TAKO_FILE).toBeUndefined();
    expect(armA.dump().settings.env.CLAUDE_CODE_EXPERIMENTAL_CODE_MODE).toBeUndefined();
    expect((await armA.listed()).map((tool) => tool.name)).not.toContain("run_tako_script");
    expect(await armA.asksFor(await armA.create("Cleo", "hold"), "ask", "tako list-bots")).toBe("asked");
  }, 120_000);
});
