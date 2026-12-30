import { spawn, type ChildProcess } from "node:child_process";
import { closeSync, existsSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { afterAll, beforeAll, expect } from "vite-plus/test";
import { launchVerificationServer, runControlTako, verificationServerEnvironment } from "../../../scripts/control-tako.ts";
import { request } from "../../../scripts/mcp-server.ts";
import { writeFileAtomic } from "../atomic.ts";
import { waitForExit } from "./cleanup.ts";
import { readHandoffs } from "./handoff-rows.ts";

export const count = (text: string, needle: string) => text.split(needle).length - 1;

const finishedLines = (text: string) => text.slice(0, text.lastIndexOf("\n") + 1).split("\n").filter(Boolean);
export const jsonl = (path: string) => existsSync(path) ? finishedLines(readFileSync(path, "utf8")).map((line) => JSON.parse(line)) : [];

type ServerOptions = { env?: NodeJS.ProcessEnv; codex?: Record<string, string> };
type CaseOptions = { env?: Record<string, string>; codex?: Record<string, string> };
type Server = Awaited<ReturnType<typeof launch>>;

async function launch(options: ServerOptions) {
  const parentEnv = { ...process.env, FAKE_CLAUDE_VERSION: "2.1.270", ...options.env };
  const session = await launchVerificationServer(parentEnv, undefined, undefined, undefined,
    { scripted: true }, options.codex ? ["codex"] : []);
  const cli = (...args: string[]) => runControlTako(args, { env: { TAKO_URL: session.info.url } }) as Promise<any>;
  const api = (path: string, body?: unknown, method = "POST") =>
    request(path, body === undefined ? {} : { method, body: JSON.stringify(body) }, session.info.url) as Promise<any>;
  let restarted: ChildProcess | undefined;
  const close = async () => {
    if (restarted) await waitForExit(restarted, { signal: "SIGTERM" });
    await session.close();
  };
  try {
    const dataDir = session.info.dataDir;
    const caseOfBotPath = join(dataDir, "case-of-bot.json");
    const caseOfBot: Record<string, { folder: string; env: Record<string, string> }> = {};
    const plan: Record<string, any> = {};
    const beginCase = (bots: string[], env: Record<string, string>) => {
      const folder = mkdtempSync(join(dataDir, "case-"));
      for (const id of bots) caseOfBot[id] = { folder, env: { FAKE_CODEX_DUMP: join(folder, "codex-dump.json"), ...env } };
      writeFileAtomic(caseOfBotPath, JSON.stringify(caseOfBot));
      return folder;
    };
    const planPath = join(dataDir, "room-plan.json");
    const launchesPath = join(dataDir, "launches.jsonl");
    const codexLaunchesPath = join(dataDir, "codex-launches.jsonl");
    const wrap = (name: string, fake: string, env: Record<string, string>) => {
      const path = join(dataDir, `${name}.mjs`);
      writeFileSync(path, [
        "#!/usr/bin/env node",
        'import { appendFileSync, existsSync, readFileSync } from "node:fs";',
        `import { agentsEnv } from ${JSON.stringify(pathToFileURL(join(process.cwd(), "apps", "server", "testing", "mounted-mcp.ts")).href)};`,
        `Object.assign(process.env, ${JSON.stringify(env)});`,
        "const argv = process.argv.slice(2);",
        "const after = (flag) => { const i = argv.indexOf(flag); return i === -1 ? null : argv[i + 1] ?? null; };",
        "let botId = null;",
        'try { for (const s of Object.values(JSON.parse(readFileSync(after("--mcp-config"), "utf8")).mcpServers ?? {})) botId = agentsEnv(s).TAKO_BOT_ID ?? botId; } catch {}',
        `const caseOfBot = existsSync(${JSON.stringify(caseOfBotPath)}) ? JSON.parse(readFileSync(${JSON.stringify(caseOfBotPath)}, "utf8"))[botId ?? process.env.TAKO_BOT_ID] : undefined;`,
        "Object.assign(process.env, caseOfBot?.env);",
        `const modeNow = () => caseOfBot && existsSync(caseOfBot.folder + ${JSON.stringify(`/${name}-mode`)}) ? readFileSync(caseOfBot.folder + ${JSON.stringify(`/${name}-mode`)}, "utf8") : "";`,
        "const launched = modeNow();",
        'const modes = Object.fromEntries(launched.trim().split(",").filter(Boolean).map((part) => part.includes("=") ? part.split("=") : ["any", part]));',
        'const mode = (after("--resume") ? modes.resume : modes.fresh) ?? modes.any;',
        `if (mode) process.env[${JSON.stringify(name === "codex" ? "FAKE_CODEX_MODE" : "FAKE_CLAUDE_MODE")}] = mode;`,
        `if (after("--resume") || after("--session-id")) appendFileSync(${JSON.stringify(launchesPath)}, JSON.stringify({ botId, pid: process.pid, resume: after("--resume"), sessionId: after("--session-id"), mode: process.env.FAKE_CLAUDE_MODE ?? "happy" }) + "\\n");`,
        `else if (argv[0] === "app-server") appendFileSync(${JSON.stringify(codexLaunchesPath)}, JSON.stringify({ botId: process.env.TAKO_BOT_ID ?? null }) + "\\n");`,
        `if (botId) process.env.FAKE_CLAUDE_PROMPTS = ${JSON.stringify(join(dataDir, "consumed-"))} + botId + ".jsonl";`,
        ...(name === "claude" ? [
          'if (after("--resume") || after("--session-id")) {',
          "  let idle = false;",
          "  const write = process.stdout.write.bind(process.stdout);",
          "  process.stdout.write = (chunk, ...rest) => {",
          "    const text = String(chunk);",
          `    if (text.includes('"subtype":"init"')) idle = false;`,
          `    if (text.includes('"type":"result"')) idle = true;`,
          "    return write(chunk, ...rest);",
          "  };",
          '  setInterval(() => { if (idle && modeNow() !== launched) write("", () => process.exit(0)); }, 50).unref();',
          "}",
        ] : []),
        'process.stdin.on("end", () => process.exit(0));',
        `if (after("--resume") && modes.holdresume) { while (!existsSync(caseOfBot.folder + "/resume-hold.gate")) await new Promise((r) => setTimeout(r, 20)); }`,
        `await import(${JSON.stringify(pathToFileURL(join(process.cwd(), "apps", "server", "testing", fake)).href)});`,
      ].join("\n"), { mode: 0o700 });
      return path;
    };
    await api("/api/instances/claude", { cli: wrap("claude", "fake-claude-cli.ts", {}) }, "PATCH");
    if (options.codex) {
      await api("/api/instances/codex", { cli: wrap("codex", "fake-codex-app-server.ts",
        { FAKE_CODEX_MODE: "resume", FAKE_CODEX_ROOM_PLAN: planPath, ...options.codex }) }, "PATCH");
    }
    const restart = async (edit: (bots: any[]) => void, signal: NodeJS.Signals = "SIGTERM", extraEnv: NodeJS.ProcessEnv = {}) => {
      await waitForExit(restarted ?? session.child, { signal });
      const bots = JSON.parse(readFileSync(join(dataDir, "bots.json"), "utf8"));
      edit(bots);
      writeFileSync(join(dataDir, "bots.json"), JSON.stringify(bots, null, 2));
      const env = { ...verificationServerEnvironment(parentEnv, dataDir, Number(new URL(session.info.url).port)), ...extraEnv };
      const log = openSync(session.info.logPath, "a", 0o600);
      restarted = spawn(process.execPath, ["--experimental-strip-types", fileURLToPath(new URL("../index.ts", import.meta.url))],
        { cwd: fileURLToPath(new URL("../../..", import.meta.url)), env, stdio: ["ignore", log, log] });
      closeSync(log);
      await expect.poll(async () => {
        try { return (await fetch(`${session.info.url}/api/health`, { signal: AbortSignal.timeout(1_000) })).ok; } catch { return false; }
      }, { timeout: 20_000 }).toBe(true);
    };
    return { session, dataDir, cli, api, planPath, launchesPath, codexLaunchesPath, plan, beginCase, restart, close };
  } catch (error) {
    await close();
    throw error;
  }
}

async function createBots({ cli, api }: Server) {
  const bot = async (name: string, section: string) => (await cli("new-bot", "--name", name, "--section", section)).bot;
  const chief = await bot("Clive", "Leadership");
  const lead = await bot("Engineering lead", "Engineering");
  const qa = await bot("QA", "Engineering");
  const ops = await bot("Ops", "Engineering");
  await api(`/api/bots/${chief.id}`, { chiefOfStaff: true }, "PATCH");
  return [chief, lead, qa, ops];
}

async function playCase(server: Server, [chief, lead, qa, ops]: any[], test: (f: any) => Promise<void>, engineEnv: Record<string, string> = {}) {
  const { session, dataDir, cli, api, planPath, launchesPath, codexLaunchesPath, plan, beginCase, restart } = server;
  const folder = beginCase([chief, lead, qa, ops].map(({ id }) => id), engineEnv);
  const save = () => writeFileAtomic(planPath, JSON.stringify(plan));
  save();
  const thread = chief.activeTaskId;
  const send = async (text: string, threadId = thread) => { save(); return api(`/api/bots/${chief.id}/messages`, { text, threadId }); };
  const wait = async (threadId = thread) =>
    expect((await cli("wait", "--bot", chief.id, "--task", threadId, "--timeout", "40")).status).toBe("settled");
  const turns = (botId = chief.id) => jsonl(`${planPath}.evidence.jsonl`).filter((turn: any) => turn.botId === botId);
  const prompt = (turn: any) => String(turn?.prompt?.message?.content ?? "");
  const messages = async (threadId = thread) => (await api(`/api/threads/${threadId}/messages`)).messages;
  const nodes = () => readHandoffs(dataDir);
  const root = () => nodes().filter((node: any) => !node.parentId && node.threadId === thread).at(-1);
  const task = (threadId = thread) => JSON.parse(readFileSync(join(dataDir, "bots.json"), "utf8"))
    .find((b: any) => b.id === chief.id).tasks.find((stored: any) => stored.threadId === threadId);
  const handed = (threadId = thread) => task(threadId).handedMessages;
  const idle = (threadId = thread) => expect.poll(async () => (await api("/api/bots")).bots.find((b: any) => b.id === chief.id)
    .tasks.find((stored: any) => stored.threadId === threadId).busy, { timeout: 30_000 }).toBe(false);
  const launches = (botId = chief.id) => jsonl(launchesPath).filter((launch: any) => launch.botId === botId);
  const nativeSession = (botId = chief.id) => {
    const launch = launches(botId).at(-1);
    return launch?.resume ?? launch?.sessionId ?? null;
  };
  const consumed = (botId = chief.id) => jsonl(join(dataDir, `consumed-${botId}.jsonl`)).length;
  const codexLaunches = (botId = chief.id) => jsonl(codexLaunchesPath).filter((launch: any) => launch.botId === botId);
  const codexCalls = () => JSON.parse(readFileSync(join(folder, "codex-dump.json"), "utf8")).calls as Array<{ method: string; params: any }>;
  const codexModels = async () => (await cli("models")).instances.find((item: any) => item.instanceId === "codex").models.options.map((m: any) => m.id);
  const selectModel = (model: string, extra: Record<string, unknown> = {}) =>
    api(`/api/bots/${chief.id}/tasks/${thread}`, { modelSelection: { instanceId: "codex", model, ...extra }, requireAvailableModel: true }, "PATCH");
  const alive = (pid: number) => {
    try { process.kill(pid, 0); return true; } catch (error) { return (error as NodeJS.ErrnoException).code === "EPERM"; }
  };
  const setMode = async (mode?: string, engine = "claude") => {
    const modePath = join(folder, `${engine}-mode`);
    if (mode) writeFileSync(modePath, mode);
    else rmSync(modePath, { force: true });
    const pid = engine === "claude" ? launches().at(-1)?.pid : undefined;
    if (pid) await expect.poll(() => alive(pid), { timeout: 30_000 }).toBe(false);
  };
  const gate = (name: string) => join(folder, `${name}.gate`);
  const useModel = async (instanceId: string) => {
    const model = (await cli("models")).instances.find((item: any) => item.instanceId === instanceId).models.options[0].id;
    await cli("set-model", "--bot", chief.id, "--instance", instanceId, "--model", model, "--task", thread);
  };
  const open = (path: string) => writeFileSync(path, "open");
  await test({ session, dataDir, cli, api, chief, lead, qa, ops, plan, save, send, wait, idle, turns, prompt, messages, nodes, root, task, handed,
    launches, nativeSession, consumed, codexLaunches, codexCalls, codexModels, selectModel, setMode, gate, open, thread, useModel, restart });
}

export async function fixture(test: (f: any) => Promise<void>, options: ServerOptions = {}) {
  const server = await launch(options);
  try {
    await playCase(server, await createBots(server), test);
  } finally {
    await server.close();
  }
}

export function sharedFixture() {
  let server: Server | undefined;
  beforeAll(async () => { server = await launch({ codex: {} }); }, 120_000);
  afterAll(() => server?.close(), 60_000);
  return async (test: (f: any) => Promise<void>, { env, codex }: CaseOptions = {}) => {
    const bots = await createBots(server!);
    const each = (method: string, body?: unknown) => Promise.all(bots.map(({ id }) => server!.api(`/api/bots/${id}`, body, method)));
    if (!codex) await each("PATCH", { fallback: [] });
    try {
      await playCase(server!, bots, test, { ...env, ...codex });
    } finally {
      await each("DELETE", {});
    }
  };
}

export const warmUp = async (f: any, text = "Remember: the final answer must use the codename ORCHID_7Q.") => {
  f.plan[f.chief.id] = { reply: "Noted." };
  await f.send(text);
  await f.wait();
};

export const cursor = (f: any) => Object.values(f.task().resumeCursors)[0];
