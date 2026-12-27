import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";

import { launchVerificationServer, runControlTako, type VerificationServer } from "../../scripts/control-tako.ts";
import { LOCAL_HOSTS } from "./drivers/local-inject.ts";
import { skillMd } from "./testing/app-skills.ts";
import { removeTempDir } from "./testing/cleanup.ts";
import { requestParts, startModelStandIn, type ModelStandIn } from "./testing/model-stand-in.ts";

const engineFolder = process.env.TAKO_LIVE_ENGINE_FOLDER;
const ALL_REAL: { id: string; model: string; takoSays: null | "off" | "both" | "lists"; ownFolder?: true; elsewhere?: true }[] = [
  { id: "claudeReal", model: "claude-opus-5-6", takoSays: "off" },
  { id: "codexReal", model: "standin::gpt-5.6", takoSays: null },
  { id: "piReal", model: "standin/flagged", takoSays: null },
  { id: "piReal", model: "standin/plain", takoSays: "both" },
  { id: "deepseekReal", model: "deepseek-v4-pro", takoSays: null, ownFolder: true },
  { id: "kimiReal", model: "exo::stand-in", takoSays: null, ownFolder: true },
  { id: "copilotReal", model: "stand-in", takoSays: "both", ownFolder: true },
  { id: "geminiReal", model: "gemini-2.5-pro", takoSays: "both", ownFolder: true },
  { id: "opencodeReal", model: "standin/stand-in", takoSays: "both", ownFolder: true },
  { id: "qwenReal", model: "stand-in(openai)", takoSays: "both", ownFolder: true },
  { id: "grokReal", model: "exo::stand-in", takoSays: null },
];
const REAL = ALL_REAL.filter(({ id }) => process.env.TAKO_LIVE_ENGINES?.split(",").includes(id) ?? true);
const ALPHA = "alpha-skill", BETA = "beta-skill";

const scratch = mkdtempSync(join(tmpdir(), "tako-skill-switch-"));
let fixture: VerificationServer, provider: ModelStandIn;

function realInstances(url: string) {
  const v1 = `${url}/v1`;
  const engine = (name: string, driver: string, env: Record<string, string> = {}, files: Record<string, string | object> = {}) => {
    const home = join(scratch, name);
    for (const [path, content] of Object.entries(files)) {
      mkdirSync(dirname(join(home, path)), { recursive: true });
      writeFileSync(join(home, path), typeof content === "string" ? content : JSON.stringify(content));
    }
    return { driver, config: { cli: join(engineFolder!, name, "node_modules", ".bin", name) }, environment: { HOME: home, ...env } };
  };
  const piModel = (id: string, compat?: object) => ({ id, name: id, reasoning: false, input: ["text"], contextWindow: 200_000, maxTokens: 8_000, ...(compat ? { compat } : {}) });
  const all: Record<string, object> = {
    claudeReal: engine("claude", "claudeAgent", { ANTHROPIC_BASE_URL: url, ANTHROPIC_API_KEY: "stand-in", CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1" }),
    codexReal: engine("codex", "codex", { CODEX_HOME: join(scratch, "codex", ".codex") }, {
      ".codex/config.toml": `model_provider = "standin"\nmodel = "gpt-5.6"\n[model_providers.standin]\nname = "Stand-in"\nbase_url = "${v1}"\nwire_api = "responses"\nrequires_openai_auth = false\nsupports_websockets = false\n`,
      ".codex/auth.json": { OPENAI_API_KEY: "stand-in" },
    }),
    deepseekReal: engine("dsh", "deepseekAgent", { DEEPSEEK_API_KEY: "stand-in", DEEPSEEK_BASE_URL: v1, DEEPSEEK_API_BASE: v1 }),
    kimiReal: engine("kimi", "kimiAgent"),
    copilotReal: engine("copilot", "copilotAgent", { COPILOT_PROVIDER_BASE_URL: v1, COPILOT_PROVIDER_API_KEY: "stand-in", COPILOT_MODEL: "stand-in", COPILOT_OFFLINE: "true" }),
    geminiReal: engine("gemini", "geminiAgent", { GEMINI_API_KEY: "stand-in", GOOGLE_GEMINI_BASE_URL: url }, { ".gemini/settings.json": { security: { auth: { selectedType: "gemini-api-key" }, folderTrust: { enabled: false } } } }),
    opencodeReal: engine("opencode", "opencodeGo", { XDG_CONFIG_HOME: join(scratch, "opencode", ".config"), XDG_DATA_HOME: join(scratch, "opencode", ".local", "share") }, {
      ".config/opencode/opencode.json": { model: "standin/stand-in", small_model: "standin/stand-in", autoupdate: false, provider: { standin: { npm: "@ai-sdk/openai-compatible", name: "Stand-in", options: { baseURL: v1, apiKey: "stand-in" },
        models: { "stand-in": { name: "stand-in", limit: { context: 200_000, output: 8_000 } } } } } },
    }),
    qwenReal: engine("qwen", "qwenAgent", { STAND_IN_KEY: "stand-in" }, {
      ".qwen/settings.json": { security: { auth: { selectedType: "openai" }, folderTrust: { enabled: false } }, model: { name: "stand-in" }, modelProviders: { openai: [{ id: "stand-in", name: "stand-in", envKey: "STAND_IN_KEY", baseUrl: v1 }] } },
    }),
    grokReal: engine("grok", "grokAgent", {}, { ".grok/config.toml": "" }),
    piReal: engine("pi", "piAgent", {}, { ".pi/agent/models.json": { providers: { standin: { baseUrl: v1, api: "openai-completions", apiKey: "stand-in",
      models: [piModel("flagged", { supportsMidConvoSystemMessages: true }), piModel("plain")] } } } }),
  };
  return Object.fromEntries(REAL.map(({ id }) => [id, all[id]]));
}

async function api(method: string, path: string, body?: unknown): Promise<any> {
  const response = await fetch(fixture.info.url + path, { method, headers: { "content-type": "application/json", origin: fixture.info.url }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const result = await response.json();
  expect(response.ok, `${method} ${path}: ${JSON.stringify(result)}`).toBe(true);
  return result;
}

async function settledAfterReplyReminder(botId: string) {
  let seen = -1, quiet = 0;
  await expect.poll(async () => {
    const busy = (await api("GET", "/api/bots?messages=0")).bots.find((row: { id: string }) => row.id === botId).busy;
    quiet = !busy && provider.requests.length === seen ? quiet + 1 : 0;
    seen = provider.requests.length;
    return quiet;
  }, { timeout: 60_000, interval: 250 }).toBeGreaterThanOrEqual(4);
}

async function conversation(instance: string, model: string, cwd?: string) {
  const name = `Bot ${instance} ${model} ${cwd ? "elsewhere" : "home"}`;
  const { bot } = await api("POST", "/api/bots", { name, modelSelection: { instanceId: instance, model } });
  await api("PATCH", `/api/bots/${bot.id}`, { computer: "off", browser: false, ...(cwd ? { cwd } : {}) });
  for (const name of [ALPHA, BETA]) await api("POST", `/api/bots/${bot.id}/skill-template`, { name, description: `Does ${name}.`, source: "test", text: skillMd(name), enabled: false });
  let messages = 0;
  const turn = async () => {
    const from = provider.requests.length, text = `message number ${++messages}`;
    await runControlTako(["send", "--bot", bot.id, "--task", bot.threadId, "--text", text, "--url", fixture.info.url]);
    await runControlTako(["wait", "--bot", bot.id, "--task", bot.threadId, "--timeout", "60", "--url", fixture.info.url]);
    await settledAfterReplyReminder(bot.id);
    const parts = provider.requests.slice(from).filter((body) => (body.tools || body.contents) && [text, name].every((said) => JSON.stringify(body).includes(said))).map(requestParts);
    return parts[0] ?? [];
  };
  const set = (skill: string, enabled: boolean) => api("PATCH", `/api/bots/${bot.id}/skills/${skill}`, { enabled });
  return { turn, set };
}

async function requestGrowthAcrossSwitches(instance: string, model: string, cwd?: string) {
  const { turn, set } = await conversation(instance, model, cwd);
  await set(ALPHA, true);
  let before = await turn();
  const first = before.join("\n");
  const next = async () => {
    const now = await turn(), kept = now.length > before.length && before.every((part, at) => part === now[at]);
    const added = now.slice(before.length).join("\n");
    before = now;
    return { kept, added, whole: now.join("\n") };
  };
  const same = await next();
  await set(BETA, true);
  const on = await next();
  await set(BETA, false);
  const off = await next();
  return { first, same, on, off };
}

beforeAll(async () => {
  const exoPort = Number(new URL(LOCAL_HOSTS.find(({ id }) => id === "exo")!.baseUrl).port);
  provider = await startModelStandIn(engineFolder && REAL.some(({ model }) => model.startsWith("exo::")) ? exoPort : 0);
  fixture = await launchVerificationServer(engineFolder ? { ...process.env, TAKO_ALLOW_REAL_ENGINES: "1", TAKO_QUOTA_SWITCH: "0", TAKO_TEST_INSTANCES: JSON.stringify(realInstances(provider.url)) } : process.env);
  await api("PATCH", "/api/config", { openaiCompat: { key: "stand-in", url: `${provider.url}/v1`, model: "stand-in" } });
}, 120_000);

afterAll(async () => {
  await fixture?.close();
  await provider?.close();
  await removeTempDir(scratch);
});

it("a plain model keeps the start of its requests when a skill is switched, and is told in the same message", async () => {
  const { first, same, on, off } = await requestGrowthAcrossSwitches("openaiCompat", "stand-in");
  expect(first.split(`Does ${ALPHA}.`)).toHaveLength(2);
  expect([same.kept, on.kept, off.kept]).toEqual([true, true, true]);
  expect(on.added).toMatch(/now on too:\\n- beta-skill: Does beta-skill\./);
  expect(off.added).toContain("now off: beta-skill.");
}, 240_000);

it("Claude Code keeps its instructions and its process when a skill is switched, and finds the skill in its folder", async () => {
  const { turn, set } = await conversation("claude", (await api("GET", "/api/instances")).instances.find((row: { instanceId: string }) => row.instanceId === "claude").models.default);
  const launch = async () => {
    await turn();
    const dump = JSON.parse(readFileSync(fixture.fixtureDumpPath, "utf8")) as { pid: number; cwd: string; systemPrompt: string; systemPromptFile: string };
    return { pid: dump.pid, instructions: dump.systemPromptFile, off: /now off: (.+?)\. Use/.exec(dump.systemPrompt)?.[1], linked: [ALPHA, BETA].filter((name) => existsSync(join(dump.cwd, ".claude", "skills", name, "SKILL.md"))) };
  };
  await set(ALPHA, true);
  const start = await launch();
  expect(start.linked).toEqual([ALPHA]);
  expect(start.instructions).not.toContain(ALPHA);
  expect(start.off).toBeUndefined();
  await set(BETA, true);
  expect(await launch()).toEqual({ ...start, linked: [ALPHA, BETA] });
  await set(ALPHA, false);
  expect(await launch()).toEqual({ ...start, linked: [BETA], off: ALPHA });
}, 240_000);

describe.skipIf(!engineFolder)("the real engine", () => {
  const listed = (text: string, name: string) => text.split(`Does ${name}.`).length - 1;
  it.each(REAL.flatMap((row) => [row, { ...row, elsewhere: true as const, ...(row.ownFolder ? { takoSays: "lists" as const } : {}) }]))("$id with $model (elsewhere: $elsewhere)", async ({ id, model, elsewhere, takoSays }) => {
    const { first, same, on, off } = await requestGrowthAcrossSwitches(id, model, elsewhere && mkdtempSync(join(scratch, "project-")));
    const step = ({ kept, added }: typeof on) => `start kept: ${kept}, told: ${added.match(/.{0,90}beta-skill.{0,40}/g)?.at(-1)}`;
    console.info(`### ${id} ${model} ${elsewhere ? "elsewhere" : "home"}\non: ${step(on)}\noff: ${step(off)}`);
    expect([same.kept, on.kept, off.kept]).toEqual([true, true, true]);
    expect(listed(first, ALPHA)).toBeLessThanOrEqual(1);
    expect(first).toContain(ALPHA);
    expect(on.added).toContain(BETA);
    expect(on.added.includes("Skills now on too")).toBe(takoSays !== "off" && takoSays !== null);
    expect(off.added).toMatch(takoSays ? /now off: beta-skill/ : /(alpha|beta)-skill/);
  }, 240_000);
});
