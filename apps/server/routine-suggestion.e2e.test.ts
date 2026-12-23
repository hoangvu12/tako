import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vite-plus/test";

import { runControlDusk } from "../../scripts/control-dusk.ts";
import type { WireBot, WireMessage } from "../../packages/shared/wire.ts";
import { removeTempDir } from "./testing/cleanup.ts";
import { launchRestartableServer } from "./testing/restartable-server.ts";

const TESTING = join(dirname(fileURLToPath(import.meta.url)), "testing");

function client(url: string) {
  const api = async <T = any>(path: string, method = "GET", body?: unknown): Promise<T> => {
    const response = await fetch(url + path, { method, headers: { "content-type": "application/json", origin: url }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const result = await response.json() as T;
    expect(response.ok, `${method} ${path}: ${JSON.stringify(result)}`).toBe(true);
    return result;
  };
  const finished = async (routineId: string, runId?: string) => {
    let run: any;
    await expect.poll(async () => {
      run = (await api<{ runs: any[] }>("/api/routines")).runs.find((one) => one.routineId === routineId && (!runId || one.id === runId));
      return run?.status;
    }, { timeout: 45_000 }).toMatch(/^(completed|failed|missed|cancelled)$/);
    return run;
  };
  const say = async (bot: WireBot, text: string) => {
    await runControlDusk(["send", "--bot", bot.id, "--task", bot.threadId, "--text", text, "--url", url]);
    await runControlDusk(["wait", "--bot", bot.id, "--task", bot.threadId, "--timeout", "30", "--url", url]);
  };
  return { api, finished, say };
}

it("a routine the bot suggests waits in the chat across a restart, is made as shown by Add, and never by Dismiss or from inside a run", async () => {
  const scratch = mkdtempSync(join(tmpdir(), "dusk-suggestion-"));
  const tools = join(scratch, "tools.json");
  const server = await launchRestartableServer({ env: { FAKE_CLAUDE_MCP_TOOLS_FILE: tools } });
  const { api, finished, say } = client(server.url);
  const suggests = (name: string, instructions: string) => writeFileSync(tools, JSON.stringify([{ tool: "trigger", arguments: {
    action: "create", when: "schedule", suggest: true, name, instructions, schedule: { type: "weekly", time: "08:00", weekdays: ["monday"] } } }]));
  try {
    const { bot } = await api<{ bot: WireBot }>("/api/bots", "POST", { name: "Buyer" });
    const routines = async () => (await api<{ routines: any[] }>("/api/routines")).routines.filter((one) => one.botId === bot.id);
    const suggestions = async () => (await api<{ messages: WireMessage[] }>(`/api/threads/${bot.threadId}/messages?limit=100`)).messages.flatMap(({ card }) => card?.routineRequest?.suggested ? [card] : []);
    const answer = (requestId: string, behavior: "allow" | "deny") => api(`/api/threads/${bot.threadId}/respond`, "POST", { requestId, behavior });

    suggests("Supplier prices", "Read the supplier pages and list what got more expensive.");
    await say(bot, "what got more expensive this week?");
    suggests("Flour stock", "Count the flour bags in the stock sheet and warn below ten.");
    await say(bot, "how much flour is left?");
    rmSync(tools);
    expect(await routines()).toEqual([]);

    await server.stop();
    await server.start();
    const [prices, flour] = await suggestions();
    await answer(flour!.requestId!, "deny");
    expect(await routines()).toEqual([]);
    await answer(prices!.requestId!, "allow");
    const operation = prices!.routineRequest!.operation;
    if (operation.action !== "create") throw new Error("not a create");
    const [added, ...others] = await routines();
    expect(others).toEqual([]);
    expect(added).toMatchObject({ name: operation.routine.name, prompt: operation.routine.instructions, schedule: operation.routine.schedule, enabled: true });

    suggests("Invoice reminders", "Remind late payers about their invoices.");
    const { webhook, credential } = await api<{ webhook: { id: string }; credential: { url: string } }>("/api/webhooks", "POST", { name: "New orders", botId: bot.id, prompt: "Log the order." });
    expect((await fetch(server.hooksUrl + new URL(credential.url).pathname, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ order: 12 }) })).status).toBe(202);
    const inRun = (await finished(webhook.id)).threadId as string;
    expect(inRun).not.toBe(bot.threadId);
    expect((await api<{ messages: WireMessage[] }>(`/api/threads/${inRun}/messages?limit=100`)).messages.filter(({ card }) => card?.routineRequest)).toEqual([]);
    expect(await suggestions()).toHaveLength(2);
  } finally {
    await server.close();
    rmSync(scratch, { recursive: true, force: true });
  }
}, 180_000);

it("a bot working for another bot suggests no routine where nobody can add it, and says so in its answer", async () => {
  const suggestion = { tool: "trigger", arguments: { action: "create", when: "schedule", suggest: true, name: "Stock count",
    instructions: "Count the flour bags in the stock sheet.", schedule: { type: "weekly", time: "08:00", weekdays: ["monday"] } } };
  const scratch = mkdtempSync(join(tmpdir(), "dusk-suggestion-job-"));
  const asks = join(scratch, "asks.json");
  const cli = join(TESTING, "fake-claude-cli.ts");
  const server = await launchRestartableServer({ instances: {
    claude: { driver: "claudeAgent", config: { cli }, environment: { FAKE_CLAUDE_MCP_TOOLS_FILE: asks } },
    counter: { driver: "claudeAgent", config: { cli }, environment: { FAKE_CLAUDE_MCP_TOOLS: JSON.stringify([suggestion]), FAKE_CLAUDE_MCP_REPLY: "1" } },
  } });
  const { api, say } = client(server.url);
  const newBot = async (name: string, instanceId: string) =>
    (await api<{ bot: WireBot }>("/api/bots", "POST", { name, modelSelection: { instanceId, model: "claude-sonnet-5" } })).bot;
  try {
    const buyer = await newBot("Buyer", "claude");
    const counter = await newBot("Counter", "counter");
    const counterSaid = async () => {
      const threads = (await api<{ bots: WireBot[] }>("/api/bots?messages=0")).bots.find((bot) => bot.id === counter.id)!.tasks!.map((task) => task.threadId);
      return (await Promise.all(threads.map(async (id) => (await api<{ messages: WireMessage[] }>(`/api/threads/${id}/messages?limit=100`)).messages))).flat();
    };
    writeFileSync(asks, JSON.stringify([{ tool: "coordinate_bots", arguments: { title: "Count flour", bot_ids: [counter.id], message: "How much flour is left?" } }]));
    await say(buyer, "ask Counter how much flour is left");
    rmSync(asks, { force: true });
    await expect.poll(async () => (await counterSaid()).map((message) => message.text ?? "").join("\n"), { timeout: 45_000 }).toContain("Nobody is here to add it");
    expect((await counterSaid()).filter(({ card }) => card?.routineRequest)).toEqual([]);
  } finally {
    await server.close();
    await removeTempDir(scratch);
  }
}, 120_000);

it("a test run, then a real run, still reports the new item and keeps the notes", async () => {
  let version = "Version 1.0";
  const pages = createServer((_request, response) => response.writeHead(200, { "content-type": "text/html" }).end(`<html><body><h1>Release notes</h1><p>${version}</p></body></html>`));
  await new Promise<void>((resolve) => pages.listen(0, "127.0.0.1", resolve));
  const origin = `http://127.0.0.1:${(pages.address() as AddressInfo).port}`;
  const scratch = mkdtempSync(join(tmpdir(), "dusk-test-run-"));
  const tools = join(scratch, "tools.json");
  const server = await launchRestartableServer({ env: { DUSK_PROBE_LOOPBACK_ORIGIN: origin, FAKE_CLAUDE_MCP_TOOLS_FILE: tools, FAKE_CLAUDE_REPLIES: JSON.stringify(["Version 1.1 adds dark mode."]) } });
  const { api, finished, say } = client(server.url);
  try {
    const { bot } = await api<{ bot: WireBot }>("/api/bots", "POST", { name: "Watcher" });
    const { routine } = await api<{ routine: { id: string } }>("/api/routines", "POST", { name: "Release notes", prompt: "Tell me what is new in the release notes.", botId: bot.id, continuity: true,
      schedule: { type: "interval", everyMinutes: 60, anchorAt: Date.now() + 3_600_000 }, probe: { kind: "page", url: `${origin}/notes` } });
    const runNow = async () => finished(routine.id, (await api<{ run: { id: string } }>(`/api/routines/${routine.id}/run`, "POST", {})).run.id);
    expect(await runNow()).toMatchObject({ report: { state: "quiet" } });

    version = "Version 1.1 adds dark mode";
    writeFileSync(tools, JSON.stringify([
      { tool: "trigger", arguments: { action: "run_now", trigger_id: routine.id, test: true } },
      { tool: "trigger", arguments: { action: "note", note: "Told them about 1.1." } },
    ]));
    await say(bot, "test the release notes routine");
    await expect.poll(async () => (await api<{ runs: any[] }>("/api/routines")).runs.filter((run) => run.dryRun && run.finishedAt).map((run) => run.output), { timeout: 45_000 })
      .toContainEqual(expect.stringContaining("dark mode"));
    rmSync(tools);
    expect((await api<{ routines: any[] }>("/api/routines")).routines[0].notes ?? "").toBe("");

    expect(await runNow()).toMatchObject({ status: "completed", prompt: expect.stringContaining("Version 1.1 adds dark mode") });
    expect(await runNow()).toMatchObject({ report: { state: "quiet" } });
  } finally {
    await server.close();
    pages.close();
    rmSync(scratch, { recursive: true, force: true });
  }
}, 180_000);

it.skipIf(process.platform === "win32")("a scheduled run opens the skill its instructions name, on Claude Code, Codex and Pi", async () => {
  const scratch = mkdtempSync(join(tmpdir(), "dusk-names-skill-"));
  const file = (name: string) => join(scratch, name);
  const server = await launchRestartableServer({ env: { TAKO_BOT_CLI: "1" }, instances: {
    claude: { driver: "claudeAgent", config: { cli: join(TESTING, "fake-claude-cli.ts") }, environment: { FAKE_CLAUDE_TOOL_CALLS_FILE: file("claude.json"), FAKE_CLAUDE_RUN_BASH: "1" } },
    codex: { driver: "codex", config: { cli: join(TESTING, "fake-codex-app-server.ts"), fullAuto: true }, environment: { FAKE_CODEX_COMMAND_FILE: file("codex.sh"), FAKE_CODEX_RUN_COMMAND: "1" } },
    pi: { driver: "piAgent", config: { cli: join(TESTING, "fake-pi-cli.ts"), fullAuto: true }, environment: { FAKE_PI_MODE: "command", FAKE_PI_COMMAND_FILE: file("pi.sh") } },
  } });
  const { api, finished } = client(server.url);
  const opens = (engine: string) => `tako read-skill --name supplier-price-check > '${file(`${engine}.md`)}' 2>&1`;
  writeFileSync(file("claude.json"), JSON.stringify([{ name: "Bash", input: { command: opens("claude") } }]));
  writeFileSync(file("codex.sh"), opens("codex"));
  writeFileSync(file("pi.sh"), opens("pi"));
  try {
    await api("/api/config", "PATCH", { features: { skillsLibrary: true } });
    await api("/api/skills-library", "POST", { text: "---\nname: supplier-price-check\ndescription: Checks supplier prices and flags the rises.\n---\n\n- Skip lines that say promo.\n" });
    await api("/api/skills-library/supplier-price-check", "PATCH", { enabled: true });
    await api("/api/skills-library/supplier-price-check", "PATCH", { everyBot: true });
    for (const [engine, model] of [["claude", "claude-sonnet-5"], ["codex", "fake-model"], ["pi", "ollama-cloud/glm-5.2"]] as const) {
      const { bot } = await api<{ bot: WireBot }>("/api/bots", "POST", { name: `Buyer ${engine}`, modelSelection: { instanceId: engine, model } });
      const { routine } = await api<{ routine: { id: string } }>("/api/routines", "POST", { name: "Supplier price check", botId: bot.id,
        prompt: "Use the supplier-price-check skill for the bakery account.", schedule: { type: "once", at: Date.now() + 2_000 } });
      expect(await finished(routine.id), engine).toMatchObject({ status: "completed", triggerSource: "schedule" });
      expect(readFileSync(file(`${engine}.md`), "utf8"), engine).toContain("Skip lines that say promo.");
    }
  } finally {
    await server.close();
    await removeTempDir(scratch);
  }
}, 180_000);
