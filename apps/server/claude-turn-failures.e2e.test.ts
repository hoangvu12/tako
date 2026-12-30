// The fake CLI replays the frames Claude Code 2.1.295 really sent (Oct 8-10): a weekly limit reported as "update required"
// then "stop_sequence", and a session the CLI lost after a long idle ending the turn empty.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { expect, it } from "vite-plus/test";
import { launchVerificationServer, runControlTako } from "../../scripts/control-tako.ts";
import { rebuiltSessionNotice } from "./resume-recovery.ts";

const weekly = (resetsAt: number) => ({
  FAKE_CLAUDE_RATE_LIMIT: JSON.stringify({ status: "rejected", resetsAt, rateLimitType: "seven_day", overageStatus: "rejected", isUsingOverage: false }),
});

/** A verification server whose Claude runs each turn in the fake mode
 * `modes` (a JSON file of "<thread>:<bot>", thread or bot id → {mode, env})
 * names for it, most specific first; any other turn is a happy one. */
async function launch() {
  const fixture = await launchVerificationServer();
  const { url, dataDir } = fixture.info;
  const api = async (method: string, path: string, body?: unknown) => {
    const response = await fetch(url + path, {
      method,
      headers: { "content-type": "application/json", origin: url },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const value = await response.json() as any;
    expect(response.ok, `${method} ${path} ${response.status}: ${JSON.stringify(value)}`).toBe(true);
    return value;
  };
  const control = (args: string[]) => runControlTako([...args, "--url", url]) as Promise<any>;
  const messages = async (threadId: string) => (await api("GET", `/api/threads/${threadId}/messages?limit=100`)).messages as any[];
  const modes = join(dataDir, "fake-modes.json");
  writeFileSync(modes, "{}");
  const wrapper = join(dataDir, "fake-claude.mjs");
  writeFileSync(wrapper, [
    "#!/usr/bin/env node",
    'import { readFileSync } from "node:fs";',
    'const at = process.argv.indexOf("--mcp-config");',
    `import { agentsEnv } from ${JSON.stringify(pathToFileURL(join(process.cwd(), "apps/server/testing/mounted-mcp.ts")).href)};`,
    'const agents = at < 0 ? {} : agentsEnv(JSON.parse(readFileSync(process.argv[at + 1], "utf8")).mcpServers?.agents);',
    'const thread = agents.TAKO_THREAD_ID ?? "probe";',
    'const bot = agents.TAKO_BOT_ID ?? "probe";',
    `const modes = JSON.parse(readFileSync(${JSON.stringify(modes)}, "utf8"));`,
    "const plan = modes[`${thread}:${bot}`] ?? modes[thread] ?? modes[bot] ?? {};",
    'process.env.FAKE_CLAUDE_MODE = plan.mode ?? "happy";',
    "Object.assign(process.env, plan.env ?? {});",
    `await import(${JSON.stringify(pathToFileURL(join(process.cwd(), "apps/server/testing/fake-claude-cli.ts")).href)});`,
  ].join("\n"), { mode: 0o700 });
  await api("PATCH", "/api/instances/claude", { cli: wrapper });
  const play = (key: string, mode: string, env: Record<string, string> = {}) => {
    const plan = JSON.parse(readFileSync(modes, "utf8"));
    writeFileSync(modes, JSON.stringify({ ...plan, [key]: { mode, env } }));
  };
  return { api, control, messages, play, close: fixture.close };
}

it("reports an account's weekly limit with its reset to the person, never as setup or an update", async () => {
  const { api, control, messages, play, close } = await launch();
  try {
    const chief = (await control(["new-bot", "--name", "Tango", "--section", "Ops"])).bot;
    await api("PATCH", `/api/bots/${chief.id}`, { chiefOfStaff: true });
    const pesto = (await control(["new-bot", "--name", "Pesto", "--section", "Ops"])).bot;
    play(pesto.id, "usage-limit", weekly(Math.floor(Date.now() / 1000) + 3 * 86_400));

    await control(["send", "--bot", pesto.id, "--text", "Hey talk to @Tango"]);
    await expect.poll(async () => (await messages(pesto.activeTaskId)).some((m) => m.kind === "activity" && m.tool?.ok === false), { timeout: 20_000 }).toBe(true);
    const thread = await messages(pesto.activeTaskId);
    const failed = thread.filter((m) => m.kind === "activity" && m.tool?.ok === false);
    expect(failed).toHaveLength(1);
    expect(failed[0].tool.name).toMatch(/^error: This Claude account has reached its weekly limit, which resets .+\. Until then, switch this bot to another AI or Claude account\.$/);
    expect(failed[0].tool).not.toHaveProperty("setup");
    expect(failed[0].tool).not.toHaveProperty("claudeUpdate");
    expect(thread.some((m) => m.role === "bot" && m.kind === "text" && /hit your weekly limit/.test(m.text ?? ""))).toBe(false);
  } finally {
    await close();
  }
}, 120_000);

it("goes on in a new session started from the chat when Claude cannot reopen the old one, and says so", async () => {
  const { control, messages, play, close } = await launch();
  try {
    const marketer = (await control(["new-bot", "--name", "Marketer"])).bot;
    // the CLI ends between turns, so the next one resumes the session
    play(marketer.activeTaskId, "happy", { FAKE_CLAUDE_EXIT_AFTER_TURN: "1" });
    await control(["send", "--bot", marketer.id, "--text", "Remember the launch is on Friday."]);
    expect((await control(["wait", "--bot", marketer.id, "--timeout", "30"])).status).toBe("settled");

    // weeks later: the CLI answers that resume with an error result, no exit
    play(marketer.activeTaskId, "stale-session");
    await control(["send", "--bot", marketer.id, "--text", "what this"]);
    expect((await control(["wait", "--bot", marketer.id, "--timeout", "30"])).status).toBe("settled");
    const thread = await messages(marketer.activeTaskId);
    const after = thread.slice(thread.findIndex((m) => m.role === "user" && m.text?.includes("what this")));
    expect(after.filter((m) => m.kind === "activity" && (m.tool?.name ?? "").startsWith("notice: ")).map((m) => m.tool.name)).toEqual([
      `notice: ${rebuiltSessionNotice()}`,
    ]);
    expect(after.some((m) => m.kind === "activity" && m.tool?.ok === false)).toBe(false);
    expect(after.some((m) => m.role === "bot" && m.kind === "text" && m.text)).toBe(true);
  } finally {
    await close();
  }
}, 120_000);
