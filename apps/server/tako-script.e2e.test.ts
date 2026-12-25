import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vite-plus/test";

import { runControlTako } from "../../scripts/control-tako.ts";
import type { TraceDetail, TraceList, TraceNode, TraceTool, TraceTurn } from "../../packages/shared/usage-trace.ts";
import { removeTempDir } from "./testing/cleanup.ts";
import { connectMcp, type McpMount } from "./testing/mounted-mcp.ts";
import { launchRestartableServer, type RestartableServer } from "./testing/restartable-server.ts";

type Bot = { id: string; threadId: string };

const turnsOf = (node: TraceNode): TraceTurn[] => node.kind === "turn" ? [node, ...node.children.flatMap(turnsOf)] : [];
const toolsOf = (one: TraceTurn): TraceTool[] => one.children.flatMap((child) =>
  child.kind === "tool" ? [child] : child.kind === "group" ? child.children.filter((inner): inner is TraceTool => inner.kind === "tool") : []);

const root = mkdtempSync(join(tmpdir(), "tako-script-"));
const calls = join(root, "calls.json"), results = join(root, "results.jsonl"), dump = join(root, "dump.json");
let server: RestartableServer;

beforeAll(async () => {
  server = await launchRestartableServer({ instances: {
    claude: { driver: "claudeAgent", displayName: "Fixture Claude", config: { cli: join(import.meta.dirname, "testing", "fake-claude-cli.ts") },
      environment: { FAKE_CLAUDE_TOOL_CALLS_FILE: calls, FAKE_CLAUDE_TOOL_RESULTS: results, FAKE_CLAUDE_DUMP: dump } },
  } });
}, 120_000);

afterAll(async () => {
  await server?.close();
  await removeTempDir(root);
}, 60_000);

async function api<T = any>(path: string, init: { method?: string; body?: unknown } = {}): Promise<{ status: number; body: T }> {
  const response = await fetch(`${server.url}${path}`, {
    method: init.method ?? (init.body === undefined ? "GET" : "POST"),
    headers: { "content-type": "application/json", origin: server.url },
    ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
  });
  return { status: response.status, body: await response.json().catch(() => null) as T };
}

async function create(name: string): Promise<Bot> {
  const { bot } = (await api("/api/bots", { body: { name, modelSelection: { instanceId: "claude", model: "claude-sonnet-5" } } })).body;
  expect(bot?.id, server.logPath).toBeTruthy();
  return { id: bot.id, threadId: bot.threadId };
}

async function script(bot: Bot, code: string): Promise<{ ok: boolean; text: string }> {
  writeFileSync(calls, JSON.stringify([{ server: "agents", name: "run_tako_script", input: { script: code } }]));
  rmSync(results, { force: true });
  await runControlTako(["send", "--bot", bot.id, "--task", bot.threadId, "--text", "Run it.", "--url", server.url]);
  await expect.poll(() => existsSync(results), { timeout: 30_000 }).toBe(true);
  const { ok, content } = JSON.parse(readFileSync(results, "utf8")) as { ok: boolean; content: Array<{ text: string }> | string };
  return { ok, text: typeof content === "string" ? content : content.map((part) => part.text).join("\n") };
}

async function listed(): Promise<Array<{ name: string; _meta?: unknown }>> {
  const { mcpConfig } = JSON.parse(readFileSync(dump, "utf8")) as { mcpConfig: { mcpServers: { agents: McpMount } } };
  const connection = connectMcp(mcpConfig.mcpServers.agents);
  const { result } = await connection.request("tools/list");
  await connection.close();
  return result!.tools as Array<{ name: string; _meta?: unknown }>;
}

async function receipts(): Promise<TraceTool[]> {
  const today = new Date().toISOString().slice(0, 10);
  const list = (await api<TraceList>(`/api/usage/traces?from=${today}&to=${today}`)).body;
  const details = await Promise.all(list.roots.map(async (one) => (await api<TraceDetail>(`/api/usage/traces/${encodeURIComponent(one.id)}?at=${one.startedAt}`)).body));
  return details.flatMap((detail) => detail.turns.flatMap(turnsOf).flatMap(toolsOf));
}

it("returns what two tools answered, leaves a receipt for each, and keeps every tool beside it", async () => {
  const atlas = await create("Atlas");
  const bea = await create("Bea");
  const { ok, text } = await script(atlas, `
    const { bots } = await tako("list_bots");
    const bea = bots.find((bot) => bot.name === "Bea");
    return { id: bea.id, settings: await tako("get_bot", { bot: bea.id }) };`);
  expect(ok, text).toBe(true);
  const returned = JSON.parse(/^Returned: (.*)$/m.exec(text)![1]!) as { id: string; settings: string };
  expect(returned.id).toBe(bea.id);
  expect(returned.settings).toContain("Bea");
  expect(text).toContain("2 steps ran.");
  await expect.poll(async () => (await receipts()).filter((tool) => tool.status === "ok").map((tool) => tool.name).sort(), { timeout: 20_000 })
    .toEqual(["get_bot", "list_bots", "run_tako_script"]);
  const tools = await listed();
  expect(tools.map((tool) => tool.name)).toEqual(expect.arrayContaining(["list_bots", "get_bot", "trigger", "send_message"]));
  expect(tools.find((tool) => tool.name === "run_tako_script")).not.toHaveProperty("_meta");
}, 90_000);

it("gets data, not text, from the lookups that list things", async () => {
  const { ok, text } = await script(await create("Finn"), `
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
  const { ok, text } = await script(await create("Cleo"), `for (;;) { try { await tako("send_message", { message: "hi" }); } catch {} }`);
  expect(ok).toBe(false);
  expect(text).toContain("send_message does not run in a script: call it directly.\nSteps:\n1. tako send_message: refused");
  await expect.poll(async () => (await receipts()).find((tool) => tool.name === "send_message")?.error ?? "", { timeout: 20_000 }).toContain("script refused");
}, 90_000);

it("ends at a call that waits for the person's approval, with its card in the chat and nothing after it run", async () => {
  const dana = await create("Dana");
  expect((await api(`/api/bots/${dana.id}`, { method: "PATCH", body: { approvalMode: "ask" } })).status).toBe(200);
  const { ok, text } = await script(dana, `
    await tako("background_job", { action: "start", label: "Shelves", command: "sleep 30" });
    await tako("create_document", { title: "After", content: "Too late" });`);
  expect(ok).toBe(false);
  expect(text).toContain("A card now asks the person");
  expect(text).toContain("Steps:\n1. tako background_job: refused");
  expect(text).not.toContain("create_document");
  const { messages } = (await api(`/api/threads/${dana.threadId}/messages?limit=100`)).body as { messages: Array<{ card?: { tool?: string; answered?: string } }> };
  expect(messages.filter((message) => message.card?.tool === "background_job" && !message.card.answered)).toHaveLength(1);
}, 90_000);

it("refuses a tool the person took from the bot", async () => {
  const eve = await create("Eve");
  expect((await api(`/api/bots/${eve.id}`, { method: "PATCH", body: { toolScope: { deny: ["mcp:agents:get_bot"] } } })).status).toBe(200);
  const { ok, text } = await script(eve, `await tako("list_bots"); await tako("get_bot", { bot: "${eve.id}" });`);
  expect(ok).toBe(false);
  expect(text).toContain("get_bot is not available in this conversation.");
  expect(text).toContain("1. tako list_bots: done\n2. tako get_bot: refused");
}, 90_000);

it("is not offered to a read-and-draft run", async () => {
  writeFileSync(calls, "[]");
  const gale = await create("Gale");
  const { routine } = (await api("/api/routines", { body: { name: "Quiet look", prompt: "Look around.", botId: gale.id, enabled: false, access: "read-and-draft",
    schedule: { type: "interval", everyMinutes: 60, anchorAt: Date.now() + 3_600_000 } } })).body;
  const { run } = (await api(`/api/routines/${routine.id}/run`, { body: {} })).body;
  await expect.poll(async () => (await api("/api/routines")).body.runs.find((one: { id: string }) => one.id === run.id)?.status, { timeout: 30_000 }).toBe("completed");
  const names = (await listed()).map((tool) => tool.name);
  expect(names).toContain("session_search");
  expect(names).not.toContain("run_tako_script");
}, 90_000);
