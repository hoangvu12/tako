import { spawn, type ChildProcess } from "node:child_process";
import { closeSync, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vite-plus/test";
import { runControlTako, verificationServerArgs, verificationServerEnvironment } from "../../scripts/control-tako.ts";
import { removeTempDir, waitForExit } from "./testing/cleanup.ts";
import { freePortBlock } from "./testing/ports.ts";

const FAKE_CLI = fileURLToPath(new URL("./testing/fake-claude-cli.ts", import.meta.url));
const FAKE_CODEX = fileURLToPath(new URL("./testing/fake-codex-app-server.ts", import.meta.url));
const jsonLines = (path: string): any[] => existsSync(path)
  ? readFileSync(path, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line)) : [];

interface Fixture {
  api: (method: string, path: string, body?: unknown) => Promise<any>;
  control: (...args: string[]) => Promise<any>;
  reachedClaude: () => any[];
  reachedBackup: () => any[];
  signInInsideTheProgram: () => void;
}

async function withAnsweringClaudeThatReadsSignedOut(check: (fixture: Fixture) => Promise<void>, storedLogin: "none" | "missing-at-first" = "none") {
  const port = await freePortBlock([0, 1]);
  const url = `http://127.0.0.1:${port}`;
  const dataDir = mkdtempSync(join(tmpdir(), "tako-signed-out-reading-"));
  mkdirSync(join(dataDir, "tmp"), { recursive: true });
  const evidenceDir = join(tmpdir(), "tako-verification-evidence");
  mkdirSync(evidenceDir, { recursive: true });
  const logPath = join(evidenceDir, `signed-out-reading-${Date.now()}-${process.pid}.log`);
  const claudePrompts = join(dataDir, "claude-prompts.jsonl");
  const backupDump = join(dataDir, "backup-dump.json");
  const claudeFolder = join(dataDir, "claude-folder");
  mkdirSync(claudeFolder, { recursive: true });
  writeFileSync(join(dataDir, "config.json"), JSON.stringify({
    instances: {
      claude: { driver: "claudeAgent", displayName: "Claude", config: { cli: FAKE_CLI },
        environment: { FAKE_CLAUDE_MODE: "happy", FAKE_CLAUDE_AUTH: "out", FAKE_CLAUDE_PROMPTS: claudePrompts, FAKE_CLAUDE_TOOL_CALLS: "[]",
          ...(storedLogin === "missing-at-first" ? { FAKE_CLAUDE_HOME_FILES: "1", CLAUDE_CONFIG_DIR: claudeFolder } : {}) } },
      codex: { driver: "codex", config: { cli: FAKE_CODEX }, environment: { FAKE_CODEX_DUMP: backupDump, FAKE_CODEX_DUMP_TURNS_ONLY: "1" } },
    },
  }));
  let server: ChildProcess | undefined;
  const api = async (method: string, path: string, body?: unknown) => {
    const response = await fetch(url + path, {
      method, headers: { "content-type": "application/json", origin: url },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal: AbortSignal.timeout(30_000),
    });
    const result = await response.json();
    expect(response.ok, `${method} ${path}: ${JSON.stringify(result)}`).toBe(true);
    return result;
  };
  try {
    const env = verificationServerEnvironment({}, dataDir, port);
    const log = openSync(logPath, "a", 0o600);
    server = spawn(process.execPath, verificationServerArgs(env), { cwd: fileURLToPath(new URL("../..", import.meta.url)), env, stdio: ["ignore", log, log] });
    closeSync(log);
    await expect.poll(async () => {
      try { return (await fetch(url + "/api/health", { signal: AbortSignal.timeout(1_000) })).ok; } catch { return false; }
    }, { timeout: 90_000 }).toBe(true);
    await expect.poll(async () => {
      const { instances } = await api("GET", "/api/instances") as { instances: any[] };
      return instances.find((instance) => instance.instanceId === "codex")?.models.options.length > 0;
    }, { timeout: 30_000 }).toBe(true);
    await check({
      api,
      control: (...args) => runControlTako([...args, "--url", url]) as Promise<any>,
      reachedClaude: () => jsonLines(claudePrompts),
      reachedBackup: () => {
        try { return (JSON.parse(readFileSync(backupDump, "utf8")).calls as any[]).filter((call) => call.method === "turn/start"); } catch { return []; }
      },
      signInInsideTheProgram: () => writeFileSync(join(claudeFolder, ".credentials.json"),
        JSON.stringify({ claudeAiOauth: { accessToken: "signed-in-inside-the-program", expiresAt: Date.now() + 3_600_000 } })),
    });
  } finally {
    await waitForExit(server, { signal: "SIGTERM" });
    await removeTempDir(dataDir);
  }
}

interface Chat { botId: string; threadId: string }

async function chatOnClaude({ api, control }: Fixture, backups?: unknown[], botOn: "claude" | "codex" = "claude"): Promise<Chat> {
  const { instances } = await api("GET", "/api/instances") as { instances: any[] };
  const claude = instances.find((instance) => instance.instanceId === "claude");
  const { bot } = await control("new-bot", "--name", "Reads signed out");
  const threadId = bot.activeTaskId as string;
  if (botOn === "codex") await api("PATCH", `/api/bots/${bot.id}/tasks/${threadId}`, { modelSelection: BACKUP[0], updateBotDefault: true });
  await api("PATCH", `/api/bots/${bot.id}/tasks/${threadId}`, { modelSelection: { instanceId: "claude", model: claude.models.options[0].id }, updateBotDefault: botOn === "claude" });
  if (backups) await api("PATCH", `/api/bots/${bot.id}`, { fallback: backups });
  return { botId: bot.id, threadId };
}

async function say({ api, control }: Fixture, { botId, threadId }: Chat, text: string) {
  await control("send", "--bot", botId, "--task", threadId, "--text", text);
  const ended = (await control("wait", "--bot", botId, "--task", threadId, "--timeout", "30")).status as string;
  const messages = (await api("GET", `/api/threads/${threadId}/messages?limit=100`)).messages as any[];
  const now = (await api("GET", "/api/bots")).bots.find((entry: any) => entry.id === botId);
  const claude = ((await api("GET", "/api/instances")).instances as any[]).find((instance) => instance.instanceId === "claude");
  return {
    claude, ended,
    answer: messages.findLast((message) => message.role === "bot" && message.kind === "text" && message.turnSucceeded !== false)?.text as string | undefined,
    on: now.tasks.find((task: any) => task.threadId === threadId).modelSelection.instanceId as string,
  };
}

const CLAUDE_ANSWER = "hello from fake claude";
const BACKUP_ANSWER = "done from fake codex";
const BACKUP = [{ instanceId: "codex", model: "gpt-fake-default" }];

it("lists the models of an AI whose status reads signed out, and a message to it reaches the program and is answered", async () => {
  await withAnsweringClaudeThatReadsSignedOut(async (fixture) => {
    const asked = await say(fixture, await chatOnClaude(fixture), "ANSWER_THOUGH_IT_READS_SIGNED_OUT_5T");
    expect(asked.claude.snapshot).toMatchObject({ state: "available", authenticated: false });
    expect(asked.claude.models.options.length).toBeGreaterThan(0);
    expect(fixture.reachedClaude()).toHaveLength(1);
    expect(asked).toMatchObject({ ended: "settled", answer: CLAUDE_ANSWER, on: "claude" });
  });
}, 240_000);

it("sends the message to that AI and not to a backup the person chose, while only the status reads signed out", async () => {
  await withAnsweringClaudeThatReadsSignedOut(async (fixture) => {
    const asked = await say(fixture, await chatOnClaude(fixture, BACKUP), "STAY_ON_THE_PICKED_AI_8R");
    expect(fixture.reachedClaude()).toHaveLength(1);
    expect(fixture.reachedBackup()).toHaveLength(0);
    expect(asked).toMatchObject({ ended: "settled", answer: CLAUDE_ANSWER, on: "claude" });
  });
}, 240_000);

it("keeps a chat's own model on that AI while the bot itself runs on another AI that reads ready", async () => {
  await withAnsweringClaudeThatReadsSignedOut(async (fixture) => {
    const asked = await say(fixture, await chatOnClaude(fixture, undefined, "codex"), "OWN_MODEL_STAYS_9P");
    expect(fixture.reachedClaude()).toHaveLength(1);
    expect(asked).toMatchObject({ ended: "settled", answer: CLAUDE_ANSWER, on: "claude" });
  });
}, 240_000);

it.each([
  ["no backup chosen", undefined],
  ["a backup chosen", BACKUP],
])("asks that AI again, in the same chat and in a new one, once the person signed in inside the program after it refused a message, with %s", async (_, backups) => {
  await withAnsweringClaudeThatReadsSignedOut(async (fixture) => {
    const chat = await chatOnClaude(fixture, backups);
    const refused = await say(fixture, chat, "REFUSED_WHILE_SIGNED_OUT_2K");
    expect(fixture.reachedClaude(), "the refused message was a try at Claude itself").toHaveLength(1);
    if (backups) expect(refused).toMatchObject({ ended: "settled", answer: BACKUP_ANSWER });

    fixture.signInInsideTheProgram();
    const same = await say(fixture, chat, "SAME_CHAT_AFTER_ITS_OWN_SIGN_IN_7W");
    const fresh = await say(fixture, await chatOnClaude(fixture, backups), "NEW_CHAT_AFTER_ITS_OWN_SIGN_IN_3J");
    expect(fresh.claude.snapshot, "the status may still read signed out").toMatchObject({ state: "available" });
    expect({ same: { ended: same.ended, answer: same.answer, on: same.on }, fresh: { ended: fresh.ended, answer: fresh.answer, on: fresh.on }, reachedClaude: fixture.reachedClaude().length })
      .toEqual({ same: { ended: "settled", answer: CLAUDE_ANSWER, on: "claude" }, fresh: { ended: "settled", answer: CLAUDE_ANSWER, on: "claude" }, reachedClaude: 3 });
  }, "missing-at-first");
}, 240_000);
