import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";

import { SIGN_IN_PROMPT } from "./system-prompt.ts";
import { removeTempDir } from "./testing/cleanup.ts";
import { launchRestartableServer, type RestartableServer } from "./testing/restartable-server.ts";
import { soon } from "./testing/scripted-bots.ts";

const TESTING = join(dirname(fileURLToPath(import.meta.url)), "testing");
const FIRST_SENTENCE = SIGN_IN_PROMPT.trim().split(". ")[0]!;
const guidesIn = (text: string) => text.split(FIRST_SENTENCE).length - 1;

type Bot = { id: string; threadId: string };

describe.skipIf(process.platform === "win32")("the sign-in guide in what a bot is told", () => {
  let scratch: string;
  let server: RestartableServer;
  let thisComputer: string;

  const api = async (method: string, path: string, body?: unknown) => {
    const response = await fetch(`${server.url}/api/${path}`, { method, headers: { "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const answer = await response.json() as any;
    expect(response.ok, `${method} ${path}: ${JSON.stringify(answer)}`).toBe(true);
    return answer;
  };
  const newBot = async (name: string, settings: object = {}): Promise<Bot> => {
    const { bot } = await api("POST", "bots", { name, greeting: false });
    await api("PATCH", `bots/${bot.id}`, settings);
    return bot;
  };
  const say = async (bot: Bot, text: string, calls: object[] = []) => {
    const dump = join(scratch, "dump.json"), results = join(scratch, "results.jsonl");
    writeFileSync(join(scratch, "calls.json"), JSON.stringify(calls));
    for (const file of [dump, results]) rmSync(file, { force: true });
    await api("POST", `bots/${bot.id}/messages`, { threadId: bot.threadId, text });
    await soon(async () => (await api("GET", "bots?messages=0")).bots.find((one: Bot) => one.id === bot.id).busy).toEqual(false);
    const launched = JSON.parse(readFileSync(dump, "utf8")) as { systemPrompt: string; mcpConfig: { mcpServers: Record<string, unknown> } };
    return { told: launched.systemPrompt, tools: Object.keys(launched.mcpConfig.mcpServers), answer: calls.length ? readFileSync(results, "utf8") : "" };
  };
  const pickThisComputer = (bot: Bot) => say(bot, "Look at my desktop", [{ name: "select_computer", server: "agents", input: { computer: thisComputer } }]);

  beforeAll(async () => {
    scratch = mkdtempSync(join(tmpdir(), "tako-sign-in-guide-"));
    const browser = join(scratch, "agent-browser");
    writeFileSync(browser, `#!/bin/sh\necho '{"success":true,"data":{"sessions":[]}}'\n`, { mode: 0o755 });
    server = await launchRestartableServer({
      config: { features: { llmThreadTitles: false, smartSetupChoices: false } },
      env: { TAKO_AGENT_BROWSER_PATH: browser, TAKO_SELF_HOSTED: "1", TAKO_TEST_DESKTOP_COMPUTER_USE: "1", TAKO_AGENT_DESKTOP_PATH: join(TESTING, "fake-agent-desktop.ts") },
      instances: { claude: {
        driver: "claudeAgent", displayName: "Fixture", config: { cli: join(TESTING, "fake-claude-cli.ts") },
        environment: { FAKE_CLAUDE_DUMP: join(scratch, "dump.json"), FAKE_CLAUDE_TOOL_CALLS_FILE: join(scratch, "calls.json"), FAKE_CLAUDE_TOOL_RESULTS: join(scratch, "results.jsonl") },
      } },
    });
    mkdirSync(`${server.dataDir}-home`, { recursive: true });
    thisComputer = (await api("GET", "devices")).devices.find((device: { self: boolean }) => device.self).name;
  }, 60_000);
  afterAll(async () => {
    await server?.close();
    if (scratch) await removeTempDir(scratch);
  }, 60_000);

  it("stands there once for a bot that has only the built-in browser", async () => {
    const { told, tools } = await say(await newBot("Browses"), "Hello");
    expect(tools).toContain("browser");
    expect(guidesIn(told)).toBe(1);
  }, 60_000);

  it("stands there once from the message after a computer is picked, with a browser", async () => {
    const bot = await newBot("Works with a browser");
    expect(guidesIn((await pickThisComputer(bot)).told)).toBe(1);
    const { told, tools } = await say(bot, "Go on");
    expect(told).toContain(`You work on ${thisComputer}`);
    expect(tools).toContain("browser");
    expect(guidesIn(told)).toBe(1);
  }, 60_000);

  it("comes with the answer to the pick, then stands there once, for a bot without a browser", async () => {
    const bot = await newBot("Works without a browser", { browser: false });
    const picking = await pickThisComputer(bot);
    expect([guidesIn(picking.told), guidesIn(picking.answer)]).toEqual([0, 1]);
    const { told, tools } = await say(bot, "Go on");
    expect(told).toContain(`You work on ${thisComputer}`);
    expect(tools).not.toContain("browser");
    expect(guidesIn(told)).toBe(1);
  }, 60_000);

  it("is previewed once for a bot on the shared cloud computer, with and without a browser", async () => {
    const bot = await newBot("Previewed");
    await api("PUT", "config", { vps: { sshAlias: "fixture-vps", mode: "shared" } });
    const previewed = async () => {
      const { sections } = await api("GET", `bots/${bot.id}/system-prompt`) as { sections: Array<{ id: string; text: string }> };
      return { ids: sections.map(({ id }) => id), guides: guidesIn(sections.map(({ text }) => text).join("")) };
    };
    const withBrowser = await previewed();
    expect(withBrowser.ids).toEqual(expect.arrayContaining(["computer", "browser"]));
    expect(withBrowser.guides).toBe(1);
    await api("PATCH", `bots/${bot.id}`, { browser: false });
    const without = await previewed();
    expect(without.ids).toContain("computer");
    expect(without.ids).not.toContain("browser");
    expect(without.guides).toBe(1);
  }, 60_000);
});
