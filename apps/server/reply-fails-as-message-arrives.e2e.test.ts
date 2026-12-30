import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vite-plus/test";

import type { WireBot, WireMessage } from "../../packages/shared/wire.ts";
import { launchVerificationServer, type VerificationServer } from "../../scripts/control-tako.ts";
import { removeTempDir } from "./testing/cleanup.ts";
import { sseText, startFakeOpenAIProvider, type FakeOpenAIProvider } from "./testing/fake-openai-provider.ts";
import { hostTimeout } from "./testing/host-timeout.ts";
import { launchRestartableServer } from "./testing/restartable-server.ts";

const engine = (driver: string, cli: string, environment: Record<string, string>) =>
  ({ driver, config: { cli: join(import.meta.dirname, "testing", cli), fullAuto: true }, environment });

const REMINDER = "your last reply was written outside send_message";
const lastWords = (provider: FakeOpenAIProvider) => provider.requests.map(({ body }) => JSON.stringify(body.messages.findLast((message: { role: string }) => message.role === "user")));
const timesGiven = (prompts: string[], text: string) => prompts.join("\n").split(text).length - 1;

describe.skipIf(process.platform === "win32")("a message that reaches a reply just as it is over", () => {
  const waits = (instanceId: string) => instanceId === "onApi" ? provider.requests.some(({ body }) => JSON.stringify(body.messages).includes("FIRST")) : existsSync(join(scratch, `${instanceId}.waits`));
  const prompts = (instanceId: string) => instanceId === "onApi" ? lastWords(provider) : readFileSync(join(scratch, `${instanceId}.log`), "utf8").split("\n").filter((line) => line.includes('"turn/start"') || line.startsWith('{"prompt"'));
  let scratch: string, server: VerificationServer, provider: FakeOpenAIProvider;

  const api = async (method: string, path: string, body?: unknown): Promise<any> => {
    const response = await fetch(server.info.url + path, { method, headers: { "content-type": "application/json", origin: server.info.url }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const answer = await response.json();
    expect(response.ok, `${method} ${path}: ${JSON.stringify(answer)}`).toBe(true);
    return answer;
  };
  const chat = async (id: string): Promise<WireBot & { messages: WireMessage[] }> => (await api("GET", "/api/bots")).bots.find((bot: WireBot) => bot.id === id);

  beforeAll(async () => {
    scratch = mkdtempSync(join(tmpdir(), "tako-reply-fails-"));
    const failed = (name: string) => join(scratch, name);
    let refusals = 0;
    provider = await startFakeOpenAIProvider(({ body }) => {
      if (!JSON.stringify(body.messages).includes("SECOND")) return { stream: sseText("First half."), delayMs: 1_500 };
      return ++refusals === 1 ? { status: 400, json: { error: { message: "The request was refused." } } } : { stream: sseText("Answered.") };
    });
    const engines = (suffix: string) => ({
      [`onClaude${suffix}`]: engine("claudeAgent", "fake-claude-cli.ts", { FAKE_CLAUDE_FAILS_ON_STEER: failed(`onClaude${suffix}`), FAKE_CLAUDE_VERSION: "2.1.296" }),
      [`onCodex${suffix}`]: engine("codex", "fake-codex-app-server.ts", { FAKE_CODEX_FAILS_ON_STEER: failed(`onCodex${suffix}`) }),
      [`onPi${suffix}`]: engine("piAgent", "fake-pi-cli.ts", { FAKE_PI_FAILS_ON_STEER: failed(`onPi${suffix}`), FAKE_PI_DUMP: failed(`onPi${suffix}.log`) }),
      [`onMuse${suffix}`]: engine("museCode", "fake-muse-serve.mjs", { META_API_KEY: "synthetic-fixture-key", FAKE_MUSE_LOG: failed(`onMuse${suffix}.log`), FAKE_MUSE_FAILS_ON_STEER: failed(`onMuse${suffix}`), FAKE_MUSE_SAVED_NAMES: "[]" }),
    });
    server = await launchVerificationServer({ ...process.env, TAKO_TEST_INSTANCES: JSON.stringify({
      ...engines(""), ...engines("Ends"),
      onApi: { driver: "openai-compat", config: { url: `${provider.origin}/v1`, key: "fixture-key", model: "fixture-model" } },
    }) });
  }, hostTimeout(60_000));

  afterAll(async () => {
    await server?.close();
    await provider?.close();
    await removeTempDir(scratch);
  }, hostTimeout(30_000));

  async function secondArrives(name: string, instanceId: string, model: string, ending: "fails" | "ends") {
    const { bot } = await api("POST", "/api/bots", { name, modelSelection: { instanceId, model } });
    await api("POST", `/api/bots/${bot.id}/messages`, { text: "FIRST" });
    await vi.waitFor(async () => {
      expect(waits(instanceId)).toBe(true);
      if (instanceId.startsWith("onCodex")) expect((await chat(bot.id)).messages.map((row) => row.text)).toContain("First half.");
    }, { timeout: 20_000 });
    expect(await api("POST", `/api/bots/${bot.id}/messages`, { text: "SECOND" })).toMatchObject({ steered: true });
    writeFileSync(join(scratch, `${instanceId}.now`), ending);
    return bot.id as string;
  }

  it.concurrent.each([
    ["Claude Code", "onClaude", "claude-fake", undefined],
    ["Codex", "onCodex", "gpt-fake-default", undefined],
    ["Pi", "onPi", "ollama-cloud/glm-5.2", 1],
    ["Muse Code", "onMuse", "muse-fake-1.0", 1],
    ["an API", "onApi", "fixture-model", 2],
  ])("is answered once after the error on %s", async (name, instanceId, model, givenWithoutSending) => {
    const botId = await secondArrives(name, instanceId, model, "fails");
    await vi.waitFor(async () => {
      const { busy, messages } = await chat(botId), second = messages.find((row) => row.text === "SECOND")!;
      expect(busy).toBe(false);
      expect(messages.filter((row) => row.text === "SECOND")).toHaveLength(1);
      expect(messages.some((row) => row.tool?.name.startsWith("error:") && row.requestMessageId !== second.id)).toBe(true);
      expect(messages.filter((row) => row.kind === "digest" && row.turnSucceeded && (row.requestMessageId ?? second.id) === second.id), JSON.stringify(messages.slice(2))).toHaveLength(givenWithoutSending ? 2 : 1);
      if (givenWithoutSending) {
        expect(timesGiven(prompts(instanceId), REMINDER)).toBe(1);
        expect(timesGiven(prompts(instanceId), "SECOND")).toBe(givenWithoutSending);
      }
    }, { timeout: 15_000, interval: 200 });
  }, hostTimeout(45_000));

  it.concurrent.each([
    ["Claude Code", "onClaudeEnds", "claude-fake", ["hello from fake claude"]],
    ["Codex", "onCodexEnds", "gpt-fake-default", ["done from fake codex"]],
    ["Pi", "onPiEnds", "ollama-cloud/glm-5.2", []],
    ["Muse Code", "onMuseEnds", "muse-fake-1.0", []],
  ])("gets a turn of its own, once, after a reply that ended well on %s", async (name, instanceId, model, sentAnswers) => {
    const botId = await secondArrives(name, instanceId, model, "ends");
    await vi.waitFor(async () => {
      const { busy, messages } = await chat(botId);
      const turns = messages.filter((row) => row.kind === "digest" && row.turnSucceeded);
      expect(busy).toBe(false);
      expect(turns.length, JSON.stringify(messages.slice(2))).toBeGreaterThan(1);
    }, { timeout: 25_000, interval: 200 });
    const { messages } = await chat(botId), said = messages.filter((row) => row.kind === "text").map((row) => row.text);
    expect(said.filter((text) => text === "SECOND")).toHaveLength(1);
    expect(said.slice(said.indexOf("SECOND") + 1).filter((text) => text !== "First half.")).toEqual(sentAnswers);
  }, hostTimeout(60_000));
});

it.skipIf(process.platform === "win32")("answers such a message once when the server is killed right after the error", async () => {
  let seconds = 0;
  const provider = await startFakeOpenAIProvider(({ body }) => {
    if (!JSON.stringify(body.messages).includes("SECOND")) return { stream: sseText("First half."), delayMs: 1_500 };
    seconds += 1;
    if (seconds === 1) return { status: 400, json: { error: { message: "The request was refused." } } };
    return { stream: sseText("Answered."), delayMs: seconds === 2 ? 30_000 : 0 };
  });
  const server = await launchRestartableServer({
    instances: { onApi: { driver: "openai-compat", config: { url: `${provider.origin}/v1`, key: "fixture-key", model: "fixture-model" } } },
    config: { features: { llmThreadTitles: false, smartSetupChoices: false } },
  });
  const api = async (method: string, path: string, body?: unknown): Promise<any> =>
    (await fetch(server.url + path, { method, headers: { "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })).json();
  try {
    const { bot } = await api("POST", "/api/bots", { name: "Homebody", modelSelection: { instanceId: "onApi", model: "fixture-model" } });
    await api("POST", `/api/bots/${bot.id}/messages`, { text: "FIRST" });
    await vi.waitFor(() => expect(provider.requests.length).toBeGreaterThan(0), { timeout: 20_000 });
    await api("POST", `/api/bots/${bot.id}/messages`, { text: "SECOND" });
    await vi.waitFor(() => expect(seconds).toBe(2), { timeout: 20_000 });
    await server.stop("SIGKILL");
    await server.start();
    await vi.waitFor(async () => {
      const { busy, messages } = (await api("GET", "/api/bots")).bots.find((one: WireBot) => one.id === bot.id) as WireBot & { messages: WireMessage[] };
      expect(busy).toBe(false);
      expect(messages.filter((row) => row.text === "SECOND")).toHaveLength(1);
      expect(messages.filter((row) => row.kind === "digest" && row.turnSucceeded), JSON.stringify(messages.slice(2))).toHaveLength(2);
      expect(timesGiven(lastWords(provider), REMINDER)).toBe(1);
      expect(timesGiven(lastWords(provider), "SECOND")).toBe(3);
    }, { timeout: 20_000, interval: 200 });
  } finally {
    await server.close();
    await provider.close();
  }
}, hostTimeout(90_000));
