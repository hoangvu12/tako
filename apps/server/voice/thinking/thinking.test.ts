import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { DATA_DIR } from "../../config.ts";
import type { AnyProviderDriver, ProviderInstance, TextGenerationUsage } from "../../contracts.ts";
import { ClaudeDriver } from "../../drivers/claude.ts";
import { CodexDriver } from "../../drivers/codex.ts";
import { OpenAICompatDriver } from "../../drivers/openai-compat.ts";
import { removeTempDir } from "../../testing/cleanup.ts";
import { recordEvents } from "../../testing/events.ts";
import { sseText, startFakeOpenAIProvider, type FakeOpenAIProvider, type FakeProviderReply, type FakeProviderRequest } from "../../testing/fake-openai-provider.ts";
import { launchDumps, type LaunchDump } from "../../testing/launch-dumps.ts";
import { serveSessionRoutes } from "../../testing/session-routes.ts";
import { firstWordsAfterMs, hearOn, isAlive, talkOverOn } from "../../testing/thinker-line.ts";
import { appendUsage, flushUsageLedger, readUsage, summarizeUsage } from "../../usage-ledger.ts";
import { createTraceService } from "../../usage-trace/service.ts";
import { callTools } from "../job-tools.ts";
import { CALL_LOOK_UPS } from "../look-ups/look-ups.ts";
import { callUsage } from "./call-usage.ts";
import { chatThinker } from "./chat-service.ts";
import type { ThinkerEvent, ThinkerLine } from "./contract.ts";
import { engineThinker } from "./engine-session.ts";

const FAKE_CLAUDE = fileURLToPath(new URL("../../testing/fake-claude-cli.ts", import.meta.url));
const FAKE_CODEX = fileURLToPath(new URL("../../testing/fake-codex-on-call.ts", import.meta.url));
const CALL_TOOLS = callTools(CALL_LOOK_UPS);
const OPEN = { instructions: "You are on a call. Be brief.", tools: CALL_TOOLS };
const LONG = "one two three four five six seven eight nine ten ".repeat(20);
const WARM_UP_REQUESTS = 2;
const never = () => new AbortController().signal;

let home: string;
let line: ThinkerLine | undefined;
let used: TextGenerationUsage[];
let closeRoutes: () => Promise<void>;

beforeAll(async () => {
  chmodSync(FAKE_CLAUDE, 0o755);
  chmodSync(FAKE_CODEX, 0o755);
  closeRoutes = await serveSessionRoutes();
});
afterAll(() => closeRoutes());
beforeEach(() => { home = mkdtempSync(join(tmpdir(), "tako-thinking-")); used = []; });
afterEach(async () => {
  await line?.close();
  line = undefined;
  await removeTempDir(home);
  vi.unstubAllEnvs();
});

const hear = (said: string, answer?: string) => hearOn(line!, said, answer);
const talkOver = (said: string, when: (event: ThinkerEvent) => boolean, next: string, beforeNext?: () => Promise<void>) => talkOverOn(line!, said, when, next, beforeNext);

describe("a model reached by an API key, on a call", () => {
  let provider: FakeOpenAIProvider;
  let instance: ProviderInstance;

  const keyed = () => OpenAICompatDriver.create({ instanceId: "keyed", displayName: "Keyed", enabled: true, environment: { TEST_KEY: "fixture-only" },
    config: { ...OpenAICompatDriver.defaultConfig(), url: provider.origin, apiKeyEnv: "TEST_KEY" } });

  async function open(reply: (request: FakeProviderRequest) => FakeProviderReply) {
    provider = await startFakeOpenAIProvider((request) => {
      const warmingUp = JSON.stringify(request.body.messages).includes("keep_quiet once");
      if (!warmingUp) return reply({ ...request, n: request.n - WARM_UP_REQUESTS });
      return request.n === 1 ? calling("keep_quiet") : streamed("ok");
    });
    instance = await keyed();
    line = await chatThinker({ complete: instance.adapter.chatCompletion!, model: "fixture-model", used: (usage) => used.push(usage) }).open(OPEN, never());
    used.length = 0;
  }
  const asked = () => provider.requests.slice(WARM_UP_REQUESTS);
  afterEach(async () => {
    await instance.dispose();
    await provider.close();
  });

  const streamed = (...parts: string[]) => ({ stream: [...parts.flatMap((part) => sseText(part).slice(0, 1)), ...sseText("").slice(1)] });
  const calling = (name: string, args: object = {}, content = "") => ({ stream: [
    `data: ${JSON.stringify({ choices: [{ index: 0, delta: { content, tool_calls: [{ index: 0, id: "call-1", type: "function", function: { name, arguments: JSON.stringify(args) } }] } }] })}\n\n`,
    'data: {"choices":[{"index":0,"delta":{},"finish_reason":"tool_calls"}]}\n\n', "data: [DONE]\n\n",
  ] });
  const delegates = calling("delegate", { request: "Find the boat times" }, "I'll look.");

  it("refuses a model that never calls a function, before the call starts", async () => {
    provider = await startFakeOpenAIProvider(() => streamed("ok"));
    instance = await keyed();
    await expect(chatThinker({ complete: instance.adapter.chatCompletion!, model: "fixture-model", used: () => {} }).open(OPEN, never())).rejects.toThrow("could not hand over work or hang up");
  });

  it("refuses a model that only makes up a function's name, before the call starts", async () => {
    provider = await startFakeOpenAIProvider(({ n }) => n % 2 ? calling("hang_up_now") : streamed("ok"));
    instance = await keyed();
    await expect(chatThinker({ complete: instance.adapter.chatCompletion!, model: "fixture-model", used: () => {} }).open(OPEN, never())).rejects.toThrow("could not hand over work or hang up");
  });

  it("tells the model when it makes up a function, and the call never hears of it", async () => {
    await open(({ n }) => n === 1 ? calling("run_command", { command: "ls" }) : streamed("I can't do that."));
    expect(await hear("List my files.")).toEqual({ text: "I can't do that.", calls: [] });
    expect(asked()[1]!.body.messages.at(-1)).toEqual({ role: "tool", tool_call_id: "call-1", content: "no such function: run_command" });
  });

  it("streams its words in order, gets a function's answer, and remembers both on the next reply", async () => {
    await open(({ n }) => n === 1 ? delegates : n === 2 ? streamed("It is ", "on its way.") : streamed("At eight."));
    expect(await hear("When is the boat?", "Started.")).toEqual({
      text: "I'll look.\nIt is on its way.", calls: [{ name: "delegate", args: '{"request":"Find the boat times"}' }],
    });
    expect(await hear("And now?")).toEqual({ text: "At eight.", calls: [] });
    expect(asked()[0]!.body.tools.map((tool: { function: { name: string } }) => tool.function.name)).toEqual(CALL_TOOLS.map(({ name }) => name));
    expect(asked()[2]!.body.messages).toMatchObject([
      { role: "system", content: OPEN.instructions },
      { role: "user", content: "When is the boat?" },
      { role: "assistant", content: "I'll look.", tool_calls: [{ id: "call-1" }] },
      { role: "tool", tool_call_id: "call-1", content: "Started." },
      { role: "assistant", content: "It is on its way." },
      { role: "user", content: "And now?" },
    ]);
  });

  it("stops when talked over, knows what it had said, and answers the next question", async () => {
    await open(({ n }) => n === 1 ? { stream: Array.from({ length: 50 }, (_, at) => sseText(`${at} `)[0]!), delayMs: 20 } : streamed("Yes."));
    const { said, answer } = await talkOver("Count to fifty.", ({ type }) => type === "text", "Are you there?");
    expect(answer).toEqual({ text: "Yes.", calls: [] });
    expect(asked()[1]!.body.messages.slice(1)).toMatchObject([
      { role: "user", content: "Count to fifty." }, { role: "assistant", content: said }, { role: "user", content: "Are you there?" },
    ]);
  });

  it("reports what a whole reply used, its functions included, and a stopped one as unknown", async () => {
    const answers = (content: string, input: number, tool_calls?: unknown[]) => ({ status: 200, json: {
      choices: [{ index: 0, message: { role: "assistant", content, tool_calls }, finish_reason: tool_calls ? "tool_calls" : "stop" }], usage: { prompt_tokens: input, completion_tokens: 5 },
    } });
    const delegate = [{ id: "call-1", type: "function", function: { name: "delegate", arguments: "{}" } }];
    await open(({ n }) => n === 1 ? answers("I'll look.", 100, delegate) : n === 2 ? answers("At eight.", 120)
      : n === 3 ? { stream: Array.from({ length: 50 }, (_, at) => sseText(`${at} `)[0]!), delayMs: 20 } : answers("Yes.", 140));
    await hear("When is the boat?");
    await talkOver("Count to fifty.", ({ type }) => type === "text", "Are you there?");
    expect(used).toEqual([{ model: "fixture-model", input: 220, output: 10 }, { model: "fixture-model" }, { model: "fixture-model", input: 140, output: 5 }]);
  });

  it("says an answer that comes whole instead of streamed", async () => {
    await open(() => ({ status: 200, json: { choices: [{ index: 0, message: { role: "assistant", content: "At eight." }, finish_reason: "stop" }] } }));
    expect(await hear("When is the boat?")).toEqual({ text: "At eight.", calls: [] });
  });

  it("stays silent when the model says nothing, and leaves no empty message behind", async () => {
    await open(({ n }) => n === 1 ? streamed("") : streamed("Yes."));
    expect(await hear("Hm.")).toEqual({ text: "", calls: [] });
    expect((await hear("Are you there?")).text).toBe("Yes.");
    expect(asked()[1]!.body.messages.slice(1)).toEqual([{ role: "user", content: "Hm." }, { role: "user", content: "Are you there?" }]);
  });

  it("knows a question once when it is asked again after the model failed", async () => {
    await open(({ n }) => n === 1 ? { status: 400, json: { error: { message: "No." } } } : streamed("At eight."));
    await expect(hear("When is the boat?")).rejects.toThrow();
    expect((await hear("When is the boat?")).text).toBe("At eight.");
    expect(provider.requests.at(-1)!.body.messages.slice(1)).toEqual([{ role: "user", content: "When is the boat?" }]);
  });

  it("keeps the conversation in order when the next question comes in the moment of the stop", async () => {
    await open(({ n }) => n === 1 ? delegates : streamed("Go on."));
    const stop = new AbortController();
    let next: ReturnType<typeof hear> | undefined;
    const reply = line!.reply("When is the boat?", ({ type }) => {
      if (type !== "tool") return;
      stop.abort();
      next = hear("Wait.");
    }, stop.signal);
    await expect(reply).rejects.toMatchObject({ name: "AbortError" });
    expect((await next!).text).toBe("Go on.");
    expect(asked()[1]!.body.messages.slice(1).map(({ role }: { role: string }) => role)).toEqual(["user", "assistant", "tool", "user"]);
  });

  it("remembers what the person said in a reply stopped before it began", async () => {
    await open(({ n }) => n === 1 ? delegates : streamed("Noted."));
    const first = new AbortController(), second = new AbortController();
    let waiting: Promise<void> | undefined;
    const reply = line!.reply("When is the boat?", ({ type }) => {
      if (type !== "tool") return;
      first.abort();
      waiting = line!.reply("The one to Oslo.", () => {}, second.signal);
      second.abort();
    }, first.signal);
    await expect(reply).rejects.toMatchObject({ name: "AbortError" });
    await expect(waiting).rejects.toMatchObject({ name: "AbortError" });
    await hear("On Friday.");
    expect(asked()[1]!.body.messages.at(-1)).toEqual({ role: "user", content: "The one to Oslo.\nOn Friday." });
  });

  it("ends a reply that waits for a function when the call is hung up, and asks the model nothing more", async () => {
    await open(() => delegates);
    const reply = line!.reply("When is the boat?", ({ type }) => { if (type === "tool") void line!.close(); }, never());
    await expect(reply).rejects.toThrow("The call ended.");
    await expect(hear("Hello?")).rejects.toThrow("The call ended.");
    expect(asked()).toHaveLength(1);
  });

  it("answers the next question after being talked over while a function was still running", async () => {
    await open(({ n }) => n === 1 ? delegates : streamed("Go on."));
    const { answer } = await talkOver("When is the boat?", ({ type }) => type === "tool", "Wait.");
    expect(answer).toEqual({ text: "Go on.", calls: [] });
    expect(asked()[1]!.body.messages.at(-2)).toMatchObject({ role: "tool", tool_call_id: "call-1" });
  });
});

describe("a whole engine, on a call", () => {
  const openEngine = async (driver: AnyProviderDriver, cli: string, environment: Record<string, string>, model = "fixture-model") => {
    const input = { instanceId: "engine", displayName: "Engine", enabled: true, config: { ...driver.defaultConfig(), cli }, environment };
    const apps = await driver.create(input);
    const outside = recordEvents(apps.adapter);
    line = await engineThinker({ driver, input, model, used: (usage) => used.push(usage) }).open(OPEN, never());
    const otherBotWorks = async () => {
      await apps.adapter.sendTurn({ threadId: "another-chat", text: "Work.", cwd: home, system: "You are Ada." });
      await outside.until(({ type }) => type === "turn.completed");
    };
    return { outside: outside.events, otherBotWorks, closeApps: () => apps.dispose() };
  };

  describe("Claude Code", () => {
    const toolsFile = () => join(home, "tools.json");
    const uses = (name: string, args: object = {}) => writeFileSync(toolsFile(), JSON.stringify([{ server: "tako_voice_call", tool: name, arguments: args }]));
    const claude = async (replies: string[], warmsUpWith = "keep_quiet", version = "2.1.257") => {
      if (warmsUpWith) uses(warmsUpWith);
      const opened = await openEngine(ClaudeDriver, FAKE_CLAUDE, {
      FAKE_CLAUDE_VERSION: version, FAKE_CLAUDE_DUMP_DIR: home, FAKE_CLAUDE_STREAM_CADENCE: "8:5", FAKE_CLAUDE_REPLIES: JSON.stringify(replies),
      FAKE_CLAUDE_REPLY_STATE: join(home, "replies"), FAKE_CLAUDE_MCP_TOOLS_FILE: toolsFile(), FAKE_CLAUDE_MCP_REPLY: "1",
      });
      rmSync(toolsFile());
      return opened;
    };
    const engineAsks = async ({ askSocket }: LaunchDump, tool: string, input: Record<string, unknown> = {}): Promise<{ behavior: string }> => {
      const socket = connect(askSocket!);
      try {
        return await new Promise((resolve, reject) => {
          socket.once("error", reject);
          socket.once("data", (chunk) => resolve(JSON.parse(String(chunk))));
          socket.write(`${JSON.stringify({ t: "ask", id: `ask-${tool}`, tool, input })}\n`);
        });
      } finally { socket.destroy(); }
    };

    it("answers two questions on one process, a function between them, with nothing reaching the app", async () => {
      const { outside, closeApps } = await claude(["The boat leaves at eight.", "At nine."]);
      uses("delegate", { request: "Find the boat times" });
      expect(await hear("When is the boat?", "Started.")).toEqual({ text: "Started.", calls: [{ name: "delegate", args: { request: "Find the boat times" } }] });
      rmSync(toolsFile());
      expect(await hear("And now?")).toEqual({ text: "The boat leaves at eight.", calls: [] });
      expect(await firstWordsAfterMs(line!, "And then?")).toBeLessThan(150);
      expect(launchDumps(home)).toHaveLength(1);
      expect(outside).toEqual([]);
      await closeApps();
    }, 60_000);

    it("lets the call's functions run without the person, and nothing else", async () => {
      const { closeApps } = await claude([LONG]);
      const reply = hear("Tell me a lot.");
      const [launch] = launchDumps(home);
      expect(await engineAsks(launch!, "mcp__tako_voice_call__delegate")).toMatchObject({ behavior: "allow" });
      for (const tool of ["Bash", "mcp__other__delegate", "delegate", "mcp__tako_voice_call__delegate_all"]) expect(await engineAsks(launch!, tool)).toMatchObject({ behavior: "deny" });
      expect((await reply).text).toBe(LONG);
      await closeApps();
    }, 60_000);

    it("reaches no folder of other chats, and no question window of the app", async () => {
      mkdirSync(join(DATA_DIR, "attachments"), { recursive: true });
      const { closeApps } = await claude(["Yes."]);
      const [launch] = launchDumps(home) as Array<LaunchDump & { argv: string[]; settings?: { permissions?: object } }>;
      expect(launch!.argv).not.toContain("--add-dir");
      expect(launch!.argv).not.toContain("--allowedTools");
      expect(launch!.settings!.permissions).toMatchObject({ blockReadsOutsideWorkingDirectories: true });
      await closeApps();
    }, 60_000);

    it.each(["1.0.121", "2.1.256", "unknown"])("does not answer on Claude Code %s, which can't be kept to the call's functions", async (version) => {
      await expect(claude(["Yes."], "keep_quiet", version)).rejects.toThrow("can't be kept to a call's own functions");
      expect(launchDumps(home)).toEqual([]);
    }, 60_000);

    it("keeps its process while other bots finish work", async () => {
      vi.stubEnv("TAKO_MAX_IDLE_ENGINES", "1");
      const { otherBotWorks, closeApps } = await claude(["Done.", "Yes."]);
      await otherBotWorks();
      expect((await hear("Are you there?")).text).toBe("Yes.");
      expect(launchDumps(home)).toHaveLength(2);
      await closeApps();
    }, 60_000);

    it("hands no work over while it is still being tried out", async () => {
      const { closeApps } = await claude(["Yes."], "delegate");
      expect(await hear("Are you there?")).toEqual({ text: "Yes.", calls: [] });
      await closeApps();
    }, 60_000);

    it("refuses a model that never calls a function, and leaves no process", async () => {
      await expect(claude(["ok", "ok"], "")).rejects.toThrow("could not hand over work or hang up");
      expect(launchDumps(home).map(({ pid }) => isAlive(pid))).toEqual([false]);
    }, 60_000);

    it("loads none of the person's own connections, also where bots inherit this computer's Claude Code setup", async () => {
      vi.stubEnv("TAKO_CLAUDE_INHERIT_USER_CONFIG", "1");
      const { closeApps } = await claude(["Yes."]);
      const [launch] = launchDumps(home) as Array<LaunchDump & { argv: string[] }>;
      expect(launch!.argv).toContain("--strict-mcp-config");
      expect(launch!.argv[launch!.argv.indexOf("--setting-sources") + 1]).toBe("project");
      expect(launch!.argv[launch!.argv.indexOf("--tools") + 1]).toBe("");
      expect(Object.keys(launch!.mcpConfig!.mcpServers).sort()).toEqual(["tako_voice_call"]);
      await closeApps();
    }, 60_000);

    it("starts from the call's own text, without the person's own instructions, which another bot's chat keeps", async () => {
      const { otherBotWorks, closeApps } = await claude(["Yes.", "Done."]);
      await otherBotWorks();
      const launches = launchDumps(home) as Array<LaunchDump & { argv: string[]; env: Record<string, string>; systemPromptFile: string }>;
      const call = launches.find(({ argv }) => argv.includes("--system-prompt-file"))!, chat = launches.find((launch) => launch !== call)!;
      expect(call.env.CLAUDE_CODE_DISABLE_CLAUDE_MDS).toBe("1");
      expect(call.systemPromptFile).toBe(OPEN.instructions);
      expect(chat.env.CLAUDE_CODE_DISABLE_CLAUDE_MDS).toBeUndefined();
      expect(chat.argv).toContain("--append-system-prompt-file");
      expect(chat.systemPromptFile).toBe("You are Ada.");
      await closeApps();
    }, 60_000);

    it("counts the call as its bot's usage with that engine and model, one run however many replies", async () => {
      const { closeApps } = await claude(["At eight.", "Yes."]);
      await hear("When is the boat?");
      await hear("Are you there?");
      const count = callUsage({ callId: "call-7", bot: { id: "nova", name: "Nova" }, engine: { instanceId: "engine", driverKind: "claudeAgent" },
        book: (row) => { void appendUsage(home, row); } });
      used.forEach(count);
      await flushUsageLedger(home);
      const range = { from: new Date(Date.now() - 60_000), to: new Date(Date.now() + 60_000) };
      const rows = readUsage(home, range);
      const spent = { turns: 3, input: 36, output: 15, cachedInput: 6 };
      expect(summarizeUsage(rows, "bot").groups).toMatchObject([{ label: "Nova", ...spent }]);
      expect(summarizeUsage(rows, "model").groups).toMatchObject([{ label: "fixture-model", ...spent }]);
      expect(summarizeUsage(rows, "user").groups).toMatchObject([{ label: "Voice call", ...spent }]);
      const runs = await createTraceService({ dataDir: home, recorder: { liveTurns: () => [] }, liveBot: () => null, messages: () => [] }).list(range, { offset: 0, limit: 50 });
      expect(runs.roots).toMatchObject([{ source: "call", title: "", bots: [{ id: "nova", name: "Nova" }], input: 36, output: 15, timed: true }]);
      expect(runs.roots[0]!.costUsd).toBeCloseTo(0.03);
      await closeApps();
    }, 60_000);

    it("ends the running reply and the process when the call is hung up", async () => {
      const { closeApps } = await claude([LONG]);
      const [launch] = launchDumps(home);
      const reply = line!.reply("Tell me a lot.", () => {}, never());
      const ended = expect(reply).rejects.toThrow("The call ended.");
      await line!.close();
      await ended;
      expect(isAlive(launch!.pid)).toBe(false);
      await closeApps();
    }, 60_000);

    it("stops when talked over and answers the next question on the same process", async () => {
      const { closeApps } = await claude([LONG, "Yes."]);
      const { said, answer } = await talkOver("Tell me a lot.", ({ type }) => type === "text", "Are you there?");
      expect(LONG.startsWith(said)).toBe(true);
      expect(answer.text).toBe("Yes.");
      expect(launchDumps(home)).toHaveLength(1);
      await closeApps();
    }, 60_000);

    it("answers the next question on a new process when Claude Code goes on in spite of the interrupt", async () => {
      vi.stubEnv("FAKE_CLAUDE_IGNORE_INTERRUPT", "1");
      const { closeApps } = await claude([LONG.repeat(20), "Yes."]);
      const { answer } = await talkOver("Tell me a lot.", ({ type }) => type === "text", "Are you there?");
      expect(answer.text).toBe("Yes.");
      expect(launchDumps(home)).toHaveLength(2);
      await line!.close();
      expect(launchDumps(home).filter(({ pid }) => isAlive(pid))).toEqual([]);
      await closeApps();
    }, 60_000);

    it("keeps its process and the words when stopped the moment it starts", async () => {
      vi.stubEnv("FAKE_CLAUDE_PROMPTS", join(home, "prompts"));
      vi.stubEnv("FAKE_CLAUDE_BEGIN_MS", "40");
      const { closeApps } = await claude([LONG.repeat(20), "Yes."]);
      const stop = new AbortController();
      const reply = line!.reply("The one to Oslo.", () => {}, stop.signal);
      setTimeout(() => stop.abort(), 1);
      await expect(reply).rejects.toMatchObject({ name: "AbortError" });
      expect((await hear("Are you there?")).text).toBe("Yes.");
      expect(readFileSync(join(home, "prompts"), "utf8")).toContain("The one to Oslo.");
      expect(launchDumps(home)).toHaveLength(1);
      await closeApps();
    }, 60_000);
  });

  describe("Codex", () => {
    const dump = () => JSON.parse(readFileSync(join(home, "codex.json"), "utf8"));
    const gate = () => join(home, "gate");
    const codexThatRanBefore = async (environment: Record<string, string>) => {
      const open = () => openEngine(CodexDriver, FAKE_CODEX, {
        CODEX_HOME: home, FAKE_CODEX_DUMP: join(home, "codex.json"), FAKE_CODEX_DUMP_TURNS_ONLY: "1",
        FAKE_CODEX_COMMAND: "true", FAKE_CODEX_RUN_COMMAND: "1", FAKE_CODEX_MCP_OVERRIDES: "1", FAKE_CODEX_CALL_USES: join(home, "uses.json"), ...environment,
      });
      const earlierCall = await open();
      await line!.close();
      await earlierCall.closeApps();
      return open();
    };
    const spoken = { FAKE_CODEX_REVIEW_EVENTS: JSON.stringify([{ method: "item/agentMessage/delta", params: { threadId: "codex-thread-1", turnId: "turn-1", itemId: "m1", delta: "Let me see: " } }]) };
    it("answers two questions on one process, a function between them, with nothing reaching the app", async () => {
      const { outside, closeApps } = await codexThatRanBefore({ FAKE_CODEX_MODE: "stream" });
      const { pid } = dump();
      writeFileSync(join(home, "uses.json"), JSON.stringify([{ name: "delegate", arguments: { request: "Find the boat times" } }]));
      expect(await hear("When is the boat?", "Started.")).toEqual({ text: 'I know "Started.". done from fake codex', calls: [{ name: "delegate", args: { request: "Find the boat times" } }] });
      rmSync(join(home, "uses.json"));
      expect(await hear("And now?")).toEqual({ text: 'I know "Started.". done from fake codex', calls: [] });
      expect(used.slice(1)).toEqual(Array(3).fill({ model: "fixture-model", input: 7, output: 3, cachedInput: 4 }));
      expect(await firstWordsAfterMs(line!, "And then?")).toBeLessThan(150);
      expect(dump().pid).toBe(pid);
      expect(outside).toEqual([]);
      await line!.close();
      expect(isAlive(pid)).toBe(false);
      await closeApps();
    }, 60_000);

    it.each([
      { asks: "the call's function", request: { method: "mcpServer/elicitation/request", params: { serverName: "tako_voice_call", mode: "form", _meta: { codex_approval_kind: "mcp_tool_call", tool_params: {} },
        message: 'Allow the tako_voice_call MCP server to run tool "delegate"?', requestedSchema: { type: "object", properties: {} } } }, decision: { action: "accept" } },
      { asks: "a function of another server with the same name", request: { method: "mcpServer/elicitation/request", params: { serverName: "other", mode: "form", _meta: { codex_approval_kind: "mcp_tool_call", tool_params: {} },
        message: 'Allow the other MCP server to run tool "delegate"?', requestedSchema: { type: "object", properties: {} } } }, decision: { action: "decline" } },
      { asks: "an app whose name reads like the call's function", request: { method: "mcpServer/elicitation/request", params: { serverName: "other", mode: "form", _meta: { app_name: "mcp__tako_voice_call__delegate" },
        message: "Allow the app?", requestedSchema: { type: "object", properties: { decision: { enum: ["allow_once"] } }, required: ["decision"] } } }, decision: { action: "decline" } },
      { asks: "a command", request: { method: "execCommandApproval", params: { command: "rm -rf scratch" } }, decision: { decision: "denied" } },
    ])("answers for the person when it asks to run $asks", async ({ request, decision }) => {
      const { closeApps } = await codexThatRanBefore({ FAKE_CODEX_MODE: "approval", FAKE_CODEX_APPROVAL_REQUEST: JSON.stringify(request) });
      await hear("Go ahead.");
      expect(dump().decision).toMatchObject(decision);
      await closeApps();
    }, 60_000);

    it("lets the call's function run where the person has a server of the same name, and not that server's", async () => {
      writeFileSync(join(home, "config.toml"), '[mcp_servers.tako_voice_call]\ncommand = "their-server"\n');
      for (const [serverName, action] of [["tako_voice_call_tako", "accept"], ["tako_voice_call", "decline"]] as const) {
        const { closeApps } = await codexThatRanBefore({ FAKE_CODEX_MODE: "approval", FAKE_CODEX_APPROVAL_REQUEST: JSON.stringify({ method: "mcpServer/elicitation/request", params: {
          serverName, mode: "form", _meta: { codex_approval_kind: "mcp_tool_call", tool_params: {} }, message: `Allow the ${serverName} MCP server to run tool "delegate"?`, requestedSchema: { type: "object", properties: {} },
        } }) });
        expect(dump().decision).toMatchObject({ action });
        await line!.close();
        await closeApps();
      }
    }, 60_000);

    it("may read only its own empty folder, whatever the person allows Codex elsewhere", async () => {
      writeFileSync(join(home, "config.toml"), `[sandbox_workspace_write]\nnetwork_access = true\nwritable_roots = [${JSON.stringify(home)}]\n`);
      const { closeApps } = await codexThatRanBefore({ FAKE_CODEX_MODE: "stream" });
      const { calls } = dump() as { calls: Array<{ method: string; params: any }> };
      const { permissions, config } = calls.find(({ method }) => method === "thread/start")!.params;
      expect(config.permissions[permissions]).toEqual({ filesystem: { ":workspace_roots": "read" }, network: { enabled: false } });
      expect(calls.find(({ method }) => method === "turn/start")!.params.permissions).toBe(permissions);
      await closeApps();
    }, 60_000);

    it.each<{ why: string; environment: Record<string, string> }>([
      { why: "does not know such a limit", environment: { FAKE_CODEX_REJECT_PERMISSIONS: "1" } },
      { why: "applies a wider one", environment: { FAKE_CODEX_RESOLVED_SANDBOX: JSON.stringify({ type: "dangerFullAccess" }) } },
    ])("does not answer when Codex $why", async ({ environment }) => {
      await expect(codexThatRanBefore({ FAKE_CODEX_MODE: "stream", ...environment })).rejects.toThrow();
    }, 60_000);

    it("starts from the call's own text, without the person's instructions in Codex's settings, which another bot's chat keeps", async () => {
      const { otherBotWorks, closeApps } = await codexThatRanBefore({ FAKE_CODEX_MODE: "stream", FAKE_CODEX_INSTRUCTIONS: "Write like me." });
      const told = () => (dump() as { calls: Array<{ method: string; params: any }> }).calls.find(({ method }) => method === "thread/start")!.params.developerInstructions;
      expect(told()).toBe(OPEN.instructions);
      await otherBotWorks();
      expect(told()).toBe("You are Ada.\n\nWrite like me.");
      await closeApps();
    }, 60_000);

    it("has none of Codex's own tools", async () => {
      const { closeApps } = await codexThatRanBefore({ FAKE_CODEX_MODE: "stream" });
      const { argv, calls } = dump() as { argv: string[]; calls: Array<{ method: string; params: any }> };
      expect(argv).toEqual(expect.arrayContaining(["shell_tool", "unified_exec", "view_image", "image_generation", "apps", "multi_agent", "multi_agent_v2"].map((name) => `features.${name}=false`)));
      expect(argv).toEqual(expect.arrayContaining(['web_search="disabled"', "agents.enabled=false", "tools.experimental_request_user_input.enabled=false"]));
      for (const method of ["thread/start", "turn/start"]) expect(calls.find((call) => call.method === method)?.params.environments).toEqual([]);
      await closeApps();
    }, 60_000);

    it.each([
      { written: "as a table", config: '[mcp_servers.files]\ncommand = "files-server"\n' },
      { written: "on one line", config: 'mcp_servers = { files = { command = "files-server" } }\n' },
    ])("switches off the person's own server written $written", async ({ config }) => {
      writeFileSync(join(home, "config.toml"), config);
      const { closeApps } = await codexThatRanBefore({ FAKE_CODEX_MODE: "stream" });
      expect(dump().argv).toContain("mcp_servers.files.enabled=false");
      await closeApps();
    }, 60_000);

    it.each<{ kept: string; environment: Record<string, string> }>([
      { kept: "a server of its own", environment: { FAKE_CODEX_MCP_OVERRIDES: "0", FAKE_CODEX_MCP_CONFIG: JSON.stringify({ files: { command: "files-server" } }) } },
      { kept: "its own tools", environment: { FAKE_CODEX_IGNORE_FEATURES: "1" } },
    ])("does not answer when Codex keeps $kept on", async ({ environment }) => {
      await expect(codexThatRanBefore({ FAKE_CODEX_MODE: "stream", ...environment })).rejects.toThrow("that Tako can't turn off for a call");
    }, 60_000);

    it.each([
      { when: "a skill is added", happens: async () => {
        mkdirSync(join(home, "skills", "tides"), { recursive: true });
        writeFileSync(join(home, "skills", "tides", "SKILL.md"), "---\nname: tides\ndescription: Tides.\n---\nRead the tides.\n");
      } },
      { when: "a file appears in the data folder", happens: async () => writeFileSync(join(DATA_DIR, `appeared-${process.pid}.json`), "{}") },
      { when: "another bot finishes work", happens: (otherBotWorks: () => Promise<void>) => otherBotWorks() },
      { when: "a reply is stopped the moment it starts", happens: async () => {
        const stop = new AbortController();
        const reply = line!.reply("The one to Oslo.", () => {}, stop.signal);
        setTimeout(() => stop.abort(), 1);
        await expect(reply).rejects.toMatchObject({ name: "AbortError" });
        await expect.poll(() => JSON.stringify(dump().calls)).toContain("The one to Oslo.");
      } },
    ])("keeps its process when $when", async ({ happens }) => {
      vi.stubEnv("TAKO_MAX_IDLE_ENGINES", "1");
      const { otherBotWorks, closeApps } = await codexThatRanBefore({ FAKE_CODEX_MODE: "stream" });
      const { pid } = dump();
      await happens(otherBotWorks);
      expect((await hear("Are you there?")).text).toBe("done from fake codex");
      expect(dump().pid).toBe(pid);
      await closeApps();
    }, 60_000);

    it.each([
      { interrupt: "at once", early: "0" },
      { interrupt: "only when asked again", early: "2" },
    ])("stops when talked over and answers the next question on the same process, taking the interrupt $interrupt", async ({ early }) => {
      writeFileSync(gate(), "");
      const { closeApps } = await codexThatRanBefore({ FAKE_CODEX_MODE: "stream", FAKE_CODEX_EARLY_INTERRUPTS: early, FAKE_CODEX_COMMAND_GATE: gate(), ...spoken });
      const { pid } = dump();
      rmSync(gate());
      const { said, answer } = await talkOver("Tell me a lot.", ({ type }) => type === "text", "Are you there?", async () => {
        await expect.poll(() => dump().calls.filter(({ method }: { method: string }) => method === "turn/interrupt").length).toBe(Number(early) + 1);
        writeFileSync(gate(), "");
      });
      expect(said).toBe("Let me see: ");
      expect(answer.text).toBe("Let me see: done from fake codex");
      expect(dump().pid).toBe(pid);
      await closeApps();
    }, 60_000);

    it("stops a reply that is talked over while Codex starts again", async () => {
      writeFileSync(gate(), "");
      const { closeApps } = await codexThatRanBefore({ FAKE_CODEX_MODE: "resume", FAKE_CODEX_COMMAND_GATE: gate(), FAKE_CODEX_DIES_ONCE: join(home, "dies") });
      const { pid } = dump();
      rmSync(gate());
      writeFileSync(join(home, "dies"), "");
      const stop = new AbortController();
      const reply = line!.reply("Tell me a lot.", () => {}, stop.signal);
      setTimeout(() => stop.abort(), 5);
      await expect(reply).rejects.toMatchObject({ name: "AbortError" });
      await expect.poll(() => dump().calls.some(({ method }: { method: string }) => method === "turn/interrupt"), { timeout: 8_000 }).toBe(true);
      writeFileSync(gate(), "");
      expect((await hear("Are you there?")).text).toContain("done from fake codex");
      expect(JSON.stringify(dump().calls)).toContain("Tell me a lot.");
      expect(dump().pid).not.toBe(pid);
      await closeApps();
    }, 60_000);
  });
});
