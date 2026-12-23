import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";
import { launchVerificationServer, runControlDusk, type VerificationServer } from "../../scripts/control-dusk.ts";

type Task = { threadId: string; title: string; parent?: { threadId: string }; subagent?: { status: string } };
type Message = { role: string; kind: string; text?: string; tool?: { name: string; ok?: boolean; output?: string }; opened?: { title: string; state: string } };

const PROMPT = "Run `echo gamma` and report its output.";
const WAITING = "Gamma is being checked; I'll send the result when it's back.";
const WOKEN = "The background command finished.";
const fromSubagent = (role: "assistant" | "user", content: unknown[]) =>
  ({ frame: { type: role, parent_tool_use_id: "toolu_gamma", message: { role, content } } });

const launchAgent = [
  { frame: { type: "assistant", message: { id: "m-1", role: "assistant", content: [
    { type: "tool_use", id: "toolu_gamma", name: "Agent", input: { description: "Check gamma", subagent_type: "general-purpose", prompt: PROMPT } },
  ] } } },
  { frame: {
    type: "user",
    message: { role: "user", content: [{ type: "tool_result", tool_use_id: "toolu_gamma", content: [{ type: "text", text: "Async agent launched successfully.\nagentId: a5e1c0 (internal ID - do not mention to user.)" }] }] },
    tool_use_result: { status: "async_launched", isAsync: true, agentId: "a5e1c0", description: "Check gamma", prompt: PROMPT, outputFile: "/tmp/a5e1c0.output", canReadOutputFile: true },
  } },
];
const launchShell = (id: string) => [
  { frame: { type: "assistant", message: { id: `m-${id}`, role: "assistant", content: [{ type: "tool_use", id: `toolu_${id}`, name: "Bash", input: { command: `build ${id}`, run_in_background: true } }] } } },
  { frame: { type: "system", subtype: "task_started", task_id: id, tool_use_id: `toolu_${id}`, task_type: "local_bash", is_backgrounded: true } },
  { frame: { type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: `toolu_${id}`, content: `Command running in background with ID: ${id}` }] } } },
];
const shellEnds = (id: string, said: string) => [
  { frame: { type: "system", subtype: "task_notification", task_id: id, tool_use_id: `toolu_${id}`, status: "completed", summary: `${id} done` } },
  { frame: { type: "system", subtype: "init", tools: ["Agent", "Bash"] } },
  { text: said },
  { waitMs: 1500 },
];
const endSend = [
  { frame: { type: "assistant", message: { id: "m-2", role: "assistant", content: [
    { type: "tool_use", id: "toolu_wait", name: "mcp__agents__send_message", input: { text: WAITING, end_turn: true } },
  ] } } },
  { frame: { type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: "toolu_wait", content: "Sent." }] } } },
  { endTurn: true },
];
const agentRunsAndEnds = (whileWaiting: unknown[]) => [
  fromSubagent("assistant", [{ type: "tool_use", id: "toolu_g1", name: "Bash", input: { command: "echo gamma" } }]),
  { untilRelease: true },
  ...whileWaiting,
  fromSubagent("user", [{ type: "tool_result", tool_use_id: "toolu_g1", content: "gamma" }]),
  { frame: { type: "system", subtype: "task_notification", task_id: "a5e1c0", tool_use_id: "toolu_gamma", status: "completed", output_file: "/tmp/a5e1c0.output", summary: "Gamma report: it printed gamma." } },
  { frame: { type: "assistant", message: { id: "m-3", role: "assistant", content: [
    { type: "tool_use", id: "toolu_report", name: "Read", input: { file_path: "/tmp/a5e1c0.output" } },
  ] } } },
  { frame: { type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: "toolu_report", content: "Gamma report: it printed gamma." }] } } },
  { waitMs: 1500 },
  { notificationTurn: true },
];

function backgroundRun(script: unknown[]) {
  const gate = mkdtempSync(join(tmpdir(), "dusk-bg-subagent-"));
  const run = { release: join(gate, "release"), fixture: undefined as VerificationServer | undefined, botId: "", mainThread: "",
    cli: (..._args: string[]): Promise<any> => Promise.reject(new Error("not launched")) };
  const get = async <T>(path: string): Promise<T> =>
    (await (await fetch(`${run.fixture!.info.url}${path}`, { headers: { origin: run.fixture!.info.url } })).json()) as T;
  const messages = async (threadId: string) => (await get<{ messages: Message[] }>(`/api/threads/${threadId}/messages?limit=200`)).messages;
  const gamma = async () => (await get<{ bots: Array<{ id: string; tasks: Task[] }> }>("/api/bots?messages=0")).bots
    .find((bot) => bot.id === run.botId)!.tasks.find((task) => task.parent?.threadId === run.mainThread);
  const said = async (texts: string[]) => (await messages(run.mainThread)).flatMap((m) => m.text !== undefined && texts.includes(m.text) ? [m.text] : []);

  beforeAll(async () => {
    run.fixture = await launchVerificationServer({ ...process.env, FAKE_CLAUDE_SCRIPT: JSON.stringify(script), FAKE_CLAUDE_RELEASE: run.release });
    run.cli = (...args: string[]) => runControlDusk([...args, "--url", run.fixture!.info.url]) as Promise<any>;
    const { bot } = await run.cli("new-bot", "--name", "Sage");
    run.botId = bot.id;
    run.mainThread = bot.activeTaskId;
    await run.cli("send", "--bot", run.botId, "--task", run.mainThread, "--text", "Check gamma in the background.");
  }, 120_000);

  afterAll(async () => {
    await run.fixture?.close();
    rmSync(gate, { recursive: true, force: true });
  }, 60_000);

  return { run, messages, gamma, said, finish: async () => {
    writeFileSync(run.release, "");
    await run.cli("wait", "--bot", run.botId, "--task", run.mainThread, "--timeout", "60");
  } };
}

describe("a Claude bot's subagent that Claude Code runs in the background", () => {
  const { run, messages, gamma, said, finish } = backgroundRun([...launchAgent, ...endSend, ...agentRunsAndEnds([])]);

  it("stays running after a send that ends its turn and the turn's result, is done once its task_notification reports, and wakes the bot to send the result", async () => {
    await expect.poll(async () => {
      const view = await gamma();
      return { status: view?.subagent?.status, ranAfterTurnResult: view ? (await messages(view.threadId)).some((m) => m.tool?.name === "Bash") : false };
    }, { timeout: 30_000 }).toEqual({ status: "running", ranAfterTurnResult: true });

    await finish();
    const view = (await gamma())!;
    expect(view.subagent).toEqual({ status: "done" });
    const shown = (await messages(view.threadId)).filter((m) => m.role === "bot").map((m) => m.kind === "activity" ? `${m.tool?.name} -> ${m.tool?.output} (${m.tool?.ok})` : m.text);
    expect(shown).toEqual(["Bash -> gamma (true)", "Gamma report: it printed gamma."]);
    expect((await messages(run.mainThread)).find((m) => m.opened)?.opened).toMatchObject({ title: "Check gamma", state: "finished" });
    expect(await said([WAITING, WOKEN])).toEqual([WAITING, WOKEN]);
  }, 120_000);
});

describe("a Claude bot waiting on a background command and a background subagent", () => {
  const { gamma, said, finish } = backgroundRun([...launchShell("cmd"), ...launchAgent, ...endSend,
    ...agentRunsAndEnds(shellEnds("cmd", "The command has finished."))]);

  it("reports the command when it ends while the subagent runs on, then the subagent's result", async () => {
    await finish();
    expect((await gamma())?.subagent).toEqual({ status: "done" });
    expect(await said([WAITING, "The command has finished.", WOKEN])).toEqual([WAITING, "The command has finished.", WOKEN]);
  }, 120_000);
});

describe("a Claude bot waiting on two background commands", () => {
  const { said, finish } = backgroundRun([...launchShell("first"), ...launchShell("second"), ...endSend,
    ...shellEnds("first", "The first build finished."), ...shellEnds("second", "The second build finished."), { notificationTurn: true }]);

  it("reports each command as it ends", async () => {
    await finish();
    const texts = [WAITING, "The first build finished.", "The second build finished.", WOKEN];
    expect(await said(texts)).toEqual(texts);
  }, 120_000);
});
