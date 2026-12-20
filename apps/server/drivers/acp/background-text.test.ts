import { chmodSync, existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { ensureDirs } from "../../config.ts";
import type { ProviderDriver, ProviderInstance, TextGenerationUsage } from "../../contracts.ts";
import { removeTempDir } from "../../testing/cleanup.ts";
import * as procs from "../../procs.ts";
import { BACKGROUND_TEXT_TIMEOUT_MS } from "./background-text.ts";
import { createAcpDriver, type AcpConfig, type AcpSupport } from "./core.ts";
import { CursorAgentDriver } from "./cursor.ts";
import { GeminiAgentDriver } from "./gemini.ts";
import { GrokAgentDriver } from "./grok.ts";
import { QwenAgentDriver } from "./qwen.ts";

const FAKE_CLI = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "testing", "fake-acp-cli.ts");
const ENV_KEYS = ["FAKE_ACP_MODE", "FAKE_ACP_DUMP", "FAKE_ACP_DUMP_PROMPT", "FAKE_ACP_TEXT_REPLY", "FAKE_ACP_MODELS", "FAKE_ACP_MODEL_STICKS", "FAKE_ACP_CONFIG_UPDATES", "FAKE_ACP_OMIT_MODEL_VALUE"];

describe("ACP memory one-shot (generateMemoryText)", () => {
  let instance: ProviderInstance | undefined;
  let scratch: string;

  const create = async (driver: ProviderDriver<AcpConfig>) => {
    instance = await driver.create({ instanceId: "acp-memory-test", displayName: "ACP memory", environment: {}, enabled: true, config: { cli: FAKE_CLI, fullAuto: true } });
    return instance;
  };

  beforeEach(() => {
    ensureDirs();
    chmodSync(FAKE_CLI, 0o755);
    scratch = mkdtempSync(join(tmpdir(), "dusk-acp-memory-test-"));
  });

  afterEach(async () => {
    for (const key of ENV_KEYS) delete process.env[key];
    await instance?.dispose();
    instance = undefined;
    await removeTempDir(scratch);
  });

  it.each([
    ["grok cli", GrokAgentDriver],
    ["gemini", GeminiAgentDriver],
    ["cursor", CursorAgentDriver],
    ["qwen", QwenAgentDriver],
  ])("answers with the engine's own text on %s, in a fresh session with no MCP servers", async (_name, driver) => {
    process.env.FAKE_ACP_TEXT_REPLY = '[{"text":"The person likes jazz","kind":"preference"}]';
    process.env.FAKE_ACP_DUMP = join(scratch, "dump.json");
    const engine = await create(driver);
    expect(engine.generateText).toBeUndefined();
    const usage: TextGenerationUsage[] = [];
    const answer = await engine.generateMemoryText!("You are the CAPTURE step", { onUsage: (row) => usage.push(row) });
    expect(answer).toBe('[{"text":"The person likes jazz","kind":"preference"}]');
    const session = JSON.parse(readFileSync(`${process.env.FAKE_ACP_DUMP}.session.json`, "utf8"));
    expect(session.mcpServers).toEqual([]);
    expect(session.cwd).toMatch(/dusk-acp-memory-/);
    expect(existsSync(session.cwd)).toBe(false);
    expect(usage).toEqual([expect.objectContaining({ input: 12, output: 4 })]);
  });

  it("runs a call that names its model on that model, set on the session before the prompt", async () => {
    process.env.FAKE_ACP_TEXT_REPLY = "It's 1 PM in Vietnam.";
    process.env.FAKE_ACP_MODELS = "default-a,chosen-b";
    process.env.FAKE_ACP_DUMP = join(scratch, "dump.json");
    const engine = await create(GrokAgentDriver);
    await expect(engine.generateMemoryText!("what time is it there?", { model: "chosen-b" })).resolves.toBe("It's 1 PM in Vietnam.");
    const prompts = readFileSync(`${process.env.FAKE_ACP_DUMP}.prompts.jsonl`, "utf8").trim().split("\n").map((line) => JSON.parse(line));
    expect(prompts.map((prompt) => prompt.model)).toEqual(["chosen-b"]);
  });

  it("sends no prompt when the session keeps another model than the one named", async () => {
    process.env.FAKE_ACP_TEXT_REPLY = "It's 1 PM in Vietnam.";
    process.env.FAKE_ACP_MODELS = "default-a,chosen-b";
    process.env.FAKE_ACP_MODEL_STICKS = "1";
    process.env.FAKE_ACP_DUMP = join(scratch, "dump.json");
    const engine = await create(GrokAgentDriver);
    await expect(engine.generateMemoryText!("what time is it there?", { model: "chosen-b" })).rejects.toThrow(/did not confirm it runs on chosen-b/);
    expect(existsSync(`${process.env.FAKE_ACP_DUMP}.prompts.jsonl`)).toBe(false);
  });

  it("sends no prompt when only initialize names the model and the session reports none", async () => {
    process.env.FAKE_ACP_TEXT_REPLY = "It's 1 PM in Vietnam.";
    process.env.FAKE_ACP_DUMP = join(scratch, "dump.json");
    process.env.FAKE_ACP_DUMP_PROMPT = "1";
    const engine = await create(GrokAgentDriver);
    await expect(engine.generateMemoryText!("what time is it there?", { model: "fake-acp-model" })).rejects.toThrow(/fake-acp-model/);
    expect(existsSync(`${process.env.FAKE_ACP_DUMP}.prompts.jsonl`)).toBe(false);
  });

  it("switches to the named model when initialize already names it but the session leaves its own model unreported", async () => {
    process.env.FAKE_ACP_TEXT_REPLY = "It's 1 PM in Vietnam.";
    process.env.FAKE_ACP_MODELS = "default-a,fake-acp-model";
    process.env.FAKE_ACP_OMIT_MODEL_VALUE = "default-a";
    process.env.FAKE_ACP_DUMP = join(scratch, "dump.json");
    const engine = await create(GrokAgentDriver);
    await expect(engine.generateMemoryText!("what time is it there?", { model: "fake-acp-model" })).resolves.toBe("It's 1 PM in Vietnam.");
    const prompts = readFileSync(`${process.env.FAKE_ACP_DUMP}.prompts.jsonl`, "utf8").trim().split("\n").map((line) => JSON.parse(line));
    expect(prompts.map((prompt) => prompt.model)).toEqual(["fake-acp-model"]);
  });

  it("sends no prompt when an update for another session claims the named model and its own switch keeps the old one", async () => {
    process.env.FAKE_ACP_TEXT_REPLY = "It's 1 PM in Vietnam.";
    process.env.FAKE_ACP_MODELS = "default-a,chosen-b";
    process.env.FAKE_ACP_MODEL_STICKS = "1";
    process.env.FAKE_ACP_CONFIG_UPDATES = JSON.stringify([{ after: "session/new", sessionId: "another-session", configOptions: [{
      id: "model", name: "Model", category: "model", type: "select", currentValue: "chosen-b",
      options: [{ value: "default-a", name: "default-a" }, { value: "chosen-b", name: "chosen-b" }],
    }] }]);
    process.env.FAKE_ACP_DUMP = join(scratch, "dump.json");
    const engine = await create(GrokAgentDriver);
    await expect(engine.generateMemoryText!("what time is it there?", { model: "chosen-b" })).rejects.toThrow(/did not confirm it runs on chosen-b/);
    expect(existsSync(`${process.env.FAKE_ACP_DUMP}.prompts.jsonl`)).toBe(false);
  });

  it("refuses a call that must have no tools on an engine that cannot prove it, and starts nothing", async () => {
    process.env.FAKE_ACP_TEXT_REPLY = "It's 1 PM in Vietnam.";
    process.env.FAKE_ACP_DUMP = join(scratch, "dump.json");
    const engine = await create(GrokAgentDriver);
    await expect(engine.generateMemoryText!("what time is it there?", { toolFree: true })).rejects.toThrow(/cannot prove a call has no tools/);
    expect(existsSync(`${process.env.FAKE_ACP_DUMP}.session.json`)).toBe(false);
  });

  it("runs in the interactive mode even on an instance set to full auto", async () => {
    process.env.FAKE_ACP_TEXT_REPLY = "[]";
    process.env.FAKE_ACP_DUMP = join(scratch, "dump.json");
    await (await create(GrokAgentDriver)).generateMemoryText!("prompt");
    const { argv } = JSON.parse(readFileSync(process.env.FAKE_ACP_DUMP, "utf8"));
    expect(argv.slice(0, 2)).toEqual(["--permission-mode", "default"]);
  });

  it("fails closed when the agent reaches for a tool", async () => {
    const engine = await create(GrokAgentDriver);
    // the default fake turn streams text and then a tool call
    await expect(engine.generateMemoryText!("prompt")).rejects.toThrow(/tried to use a tool/);
  });

  it("refuses a permission request instead of answering it", async () => {
    process.env.FAKE_ACP_MODE = "permission";
    const engine = await create(GrokAgentDriver);
    await expect(engine.generateMemoryText!("prompt")).rejects.toThrow(/may not use|tried to use a tool/);
  });

  it("waits as long as the caller's options say", async () => {
    process.env.FAKE_ACP_MODE = "hang";
    const engine = await create(GrokAgentDriver);
    const started = Date.now();
    await expect(engine.generateMemoryText!("prompt", { timeoutMs: 500 })).rejects.toThrow(/timed out/);
    expect(Date.now() - started).toBeLessThan(BACKGROUND_TEXT_TIMEOUT_MS);
  });

  it("stops on abort", async () => {
    process.env.FAKE_ACP_MODE = "hang";
    const engine = await create(GrokAgentDriver);
    const controller = new AbortController();
    const pending = engine.generateMemoryText!("prompt", { signal: controller.signal });
    setTimeout(() => controller.abort(), 200);
    await expect(pending).rejects.toThrow(/aborted/);
  });

  it.each([false, true])("waits for process shutdown before removing its folder (tool refusal: %s)", async (refused) => {
    if (!refused) process.env.FAKE_ACP_TEXT_REPLY = "[]";
    const engine = await create(GrokAgentDriver);
    const kill = procs.killCliTree;
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const stop = vi.spyOn(procs, "killCliTree").mockImplementation(async (child, timeout) => {
      await gate;
      return kill(child, timeout);
    });
    let settled = false;
    const pending = engine.generateMemoryText!("prompt").then(
      (text) => { settled = true; return text; },
      (error: Error) => { settled = true; return error; },
    );
    try {
      await expect.poll(() => stop.mock.calls.length).toBe(1);
      expect(settled).toBe(false);
    } finally {
      release();
      await pending;
      await Promise.all(stop.mock.calls.map(([child]) => kill(child)));
      stop.mockRestore();
    }
    const outcome = await pending;
    if (refused) expect(outcome).toEqual(expect.objectContaining({ message: expect.stringMatching(/tried to use a tool/) }));
    else expect(outcome).toBe("[]");
  });

  it("strips leaked harness system messages from background replies and rejects pure leaks", async () => {
    process.env.FAKE_ACP_TEXT_REPLY =
      "The following is a <SYSTEM_MESSAGE> not actually sent.\n<SYSTEM_MESSAGE>task 1 done</SYSTEM_MESSAGE>\n[\"kept\"]";
    const engine = await create(GrokAgentDriver);
    await expect(engine.generateMemoryText!("prompt")).resolves.toBe("[\"kept\"]");

    process.env.FAKE_ACP_TEXT_REPLY = "<SYSTEM_NOTIFICATION>internal only</SYSTEM_NOTIFICATION>";
    await expect(engine.generateMemoryText!("prompt")).rejects.toThrow(/returned no text/);
  });

  it("neutralizes a leading slash command in background prompts so ACP engines cannot hijack one-shots", async () => {
    process.env.FAKE_ACP_TEXT_REPLY = "ok";
    process.env.FAKE_ACP_DUMP = join(scratch, "dump-slash.json");
    process.env.FAKE_ACP_DUMP_PROMPT = "1";
    const engine = await create(GeminiAgentDriver);
    await expect(engine.generateMemoryText!("/compact summarize this")).resolves.toBe("ok");
    const sent = JSON.parse(readFileSync(`${process.env.FAKE_ACP_DUMP}.prompt.json`, "utf8"))[0].text as string;
    expect(sent).toBe("/ compact summarize this");
  });

  it("is absent on an engine that opts out", async () => {
    const support: AcpSupport = {
      driverKind: "opt-out-test", displayName: "Opt out", models: { default: "m", options: [{ id: "m", label: "m" }] },
      defaultCli: FAKE_CLI, nativeSource: "opt-out-test.acp", loginNote: "sign in", spawnArgs: () => [],
      pickAuthMethod: () => null, authFailure: "continue", isAuthenticated: () => true, backgroundText: false,
    };
    expect((await create(createAcpDriver(support))).generateMemoryText).toBeUndefined();
  });
});
