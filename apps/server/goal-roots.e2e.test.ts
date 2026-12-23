import { spawn, type ChildProcess } from "node:child_process";
import { closeSync, existsSync, openSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { expect, it } from "vite-plus/test";

import { launchVerificationServer, runControlDusk, verificationServerArgs, verificationServerEnvironment } from "../../scripts/control-dusk.ts";
import { waitForExit } from "./testing/cleanup.ts";
import { hostTimeout } from "./testing/host-timeout.ts";
import { ownTurnText } from "./testing/room-handoff-agent.ts";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const RERUN_CHIP = "Resuming after a restart";
const GOAL_RUN_ENDED = "The goal run this step belonged to ended with the restart.";

const jsonl = (path: string): any[] => existsSync(path)
  ? readFileSync(path, "utf8").trim().split("\n").filter(Boolean).map((line) => JSON.parse(line)) : [];

type Row = Record<string, any>;
interface RuntimeDb {
  assignments: Row[];
  events: Array<{ assignmentId: string; kind: string; detail?: string }>;
}

function readRuntimeDb(dataDir: string): RuntimeDb {
  const path = join(dataDir, "runtime.db");
  if (!existsSync(path)) return { assignments: [], events: [] };
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    const assignments = (db.prepare("SELECT json FROM assignments ORDER BY created_at, id").all() as Array<{ json: string }>)
      .map((row) => JSON.parse(row.json) as Row);
    const events = (db.prepare("SELECT assignment_id, kind, detail FROM assignment_events ORDER BY id").all() as Array<{ assignment_id: string; kind: string; detail: string | null }>)
      .map((row) => ({ assignmentId: row.assignment_id, kind: row.kind, ...(row.detail == null ? {} : { detail: row.detail }) }));
    return { assignments, events };
  } finally {
    db.close();
  }
}

const chipText = (message: any): string => [message.tool?.name, message.tool?.output, message.text].filter(Boolean).join("\n");


async function scenario(test: (f: any) => Promise<void>, options: { fake?: Record<string, string>; scripted?: boolean } = {}) {
  const parentEnv: NodeJS.ProcessEnv = { ...process.env, ...options.fake };
  const session = await launchVerificationServer(parentEnv, undefined, undefined, undefined, { scripted: options.scripted !== false });
  const url = session.info.url;
  const dataDir = session.info.dataDir;
  let server: ChildProcess = session.child;
  let restarted = false;
  const restart = async (signal: NodeJS.Signals, extraEnv: Record<string, string> = {}, before?: () => void) => {
    await waitForExit(server, { signal });
    before?.();
    const env = { ...verificationServerEnvironment(parentEnv, dataDir, Number(new URL(url).port)), ...extraEnv };
    const log = openSync(session.info.logPath, "a", 0o600);
    server = spawn(process.execPath, verificationServerArgs(env), { cwd: ROOT, env, stdio: ["ignore", log, log] });
    restarted = true;
    closeSync(log);
    await expect.poll(async () => {
      try { return (await fetch(`${url}/api/health`, { signal: AbortSignal.timeout(1_000) })).ok; } catch { return false; }
    }, { timeout: 30_000 }).toBe(true);
  };
  try {
    const api = async (method: string, path: string, body?: unknown) => {
      const response = await fetch(`${url}${path}`, { method, headers: { "content-type": "application/json", origin: url },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal: AbortSignal.timeout(20_000) });
      const raw = await response.text();
      let parsed: any = raw;
      try { parsed = JSON.parse(raw); } catch {}
      return { status: response.status, body: parsed };
    };
    const cli = (...args: string[]) => runControlDusk([...args, "--url", url]) as Promise<any>;
    const bot = async (name: string, section: string) => (await cli("new-bot", "--name", name, "--section", section)).bot;
    const clive = await bot("Clive", "Leadership");
    const planPath = join(dataDir, "room-plan.json");
    const plan: Record<string, { script: unknown[] }> = { [clive.id]: { script: [] } };
    const script = (botId: string, ...entries: unknown[]) => {
      (plan[botId] ??= { script: [] }).script.push(...entries);
      writeFileSync(planPath, JSON.stringify(plan));
    };
    writeFileSync(planPath, JSON.stringify(plan));

    const bots = async () => (await api("GET", "/api/bots?messages=0")).body.bots as any[];
    const db = () => readRuntimeDb(dataDir);
    const roots = () => db().assignments.filter((row) => !row.parentId);
    const eventsOf = (id: string) => db().events.filter((event) => event.assignmentId === id).map((event) => event.kind);
    const turns = (botId?: string): any[] => jsonl(`${planPath}.evidence.jsonl`).filter((turn) => !botId || turn.botId === botId);
    const turn = (key: string) => turns().find((candidate) => candidate.planKey === key);
    const own = (record: any): string => ownTurnText(record?.prompt);
    const messages = async (threadId: string): Promise<any[]> => (await api("GET", `/api/threads/${threadId}/messages?limit=300`)).body.messages ?? [];
    const chips = async (threadId: string, text: string) => (await messages(threadId)).filter((message) => chipText(message).includes(text));
    const said = async (threadId: string, text: string) => (await messages(threadId))
      .filter((message) => message.role === "bot" && message.kind === "text" && String(message.text).includes(text)).length;
    const final = async (threadId: string, text: string, timeout = 30_000) => {
      const ended = () => roots().find((row) => row.status === "failed" || row.status === "cancelled");
      await expect.poll(async () => (await said(threadId, text)) === 1 || ended() !== undefined, { timeout }).toBe(true);
      const root = ended();
      expect(await said(threadId, text), root ? `root ${root.status} (${root.outcome}): ${root.result}` : "").toBe(1);
    };
    const gate = (name: string) => join(dataDir, `${name}.gate`);
    const open = (name: string) => writeFileSync(gate(name), "open");
    const ready = (name: string) => join(dataDir, `${name}.ready`);
    const settle = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
    try {
      await test({ api, cli, bot, clive, dataDir, script, bots, db, roots, eventsOf, turns, turn, own, messages, chips, said, final,
        gate, open, ready, settle, restart });
    } catch (error) {
      const summary = {
        turns: turns().map((record) => ({ planKey: record.planKey, unplanned: record.unplanned, threadId: record.threadId, own: own(record).slice(0, 700) })),
        assignments: db().assignments.map(({ id, parentId, status, outcome, outcomeDetail, executions, restarts, restart, result, question, answer, cards, continuation, goalRunId, level }) =>
          ({ id, parentId, status, outcome, outcomeDetail, executions, restarts, restart, result, question, answer, cards, continuation, goalRunId, level })),
        events: db().events,
      };
      console.error(`goal roots fixture state:\n${JSON.stringify(summary, null, 1)}`);
      throw error;
    }
    expect(turns().filter((record) => record.unplanned).map((record) => own(record).slice(0, 300))).toEqual([]);
  } finally {
    if (restarted) await waitForExit(server, { signal: "SIGTERM" });
    await session.close();
  }
}

const nothingLive = (f: any) => f.db().assignments.filter((row: any) => !["completed", "failed", "cancelled"].includes(row.status));

const goalDone = (detail: string) => `<dusk-goal>${JSON.stringify({ status: "completed", detail })}</dusk-goal>`;
const sendGoal = (f: any, bot: { id: string; threadId: string }, text: string) =>
  f.api("POST", `/api/bots/${bot.id}/messages`, { text, mode: "goal", threadId: bot.threadId });

it("a one-on-one goal step hands work to a teammate from its own root, and the root ends with the step", () => scenario(async (f) => {
  const mira = await f.bot("Mira", "Leadership");
  const clive = (await f.bots()).find((bot: any) => bot.id === f.clive.id);
  f.script(f.clive.id,
    { key: "C-STEP", match: ["R9-GOAL"], steps: [{ arguments: { title: "Work", bot_ids: [mira.id], message: "R9-BRIEF: check the export numbers." } }],
      reply: `R9-SENT: Mira is on it.\n${goalDone("Mira is checking the numbers.")}` },
    { key: "C1", match: ["R9-RESULT"], reply: "R9-FINAL: confirmed, 42." });
  f.script(mira.id, { key: "M0", match: ["R9-BRIEF"], reply: "R9-RESULT: the numbers add up." });
  expect((await sendGoal(f, clive, "R9-GOAL: have Mira check the export numbers.")).status).toBe(202);
  await expect.poll(() => f.db().assignments.find((row: any) => row.parentId)?.status, { timeout: 30_000 }).toBe("completed");
  const card = (await f.messages(clive.threadId)).find((message: any) => message.kind === "goal.run");
  const root = f.db().assignments.find((row: any) => !row.parentId);
  const child = f.db().assignments.find((row: any) => row.parentId);
  expect(root).toMatchObject({ goalRunId: card.goalRun.runId, assignee: { botId: f.clive.id, destination: { threadId: clive.threadId } } });
  expect(child).toMatchObject({ parentId: root.id, rootId: root.id, status: "completed", result: "R9-RESULT: the numbers add up.",
    assignee: { botId: mira.id }, requester: { kind: "bot_turn", botId: f.clive.id, threadId: clive.threadId } });
  await expect.poll(async () => (await f.messages(clive.threadId)).find((message: any) => message.kind === "goal.run")?.goalRun?.status, { timeout: 15_000 }).toBe("completed");
  await f.final(clive.threadId, "R9-FINAL", 45_000);
  await expect.poll(() => nothingLive(f), { timeout: 15_000 }).toEqual([]);
  expect(f.turns().map((record: any) => record.planKey)).toEqual(["C-STEP", "M0", "C1"]);
}), hostTimeout(120_000));

it("does not rerun a one-on-one goal step after a restart: its goal run ended with the restart", () => scenario(async (f) => {
  const clive = (await f.bots()).find((bot: any) => bot.id === f.clive.id);
  f.script(f.clive.id, { key: "C-STEP", match: ["R9R-GOAL"], readyFile: f.ready("step"), gateFile: f.gate("step"), reply: "never" });
  expect((await sendGoal(f, clive, "R9R-GOAL: publish the export page.")).status).toBe(202);
  await expect.poll(() => existsSync(f.ready("step")), { timeout: 30_000 }).toBe(true);
  const card = (await f.messages(clive.threadId)).find((message: any) => message.kind === "goal.run");
  await expect.poll(() => f.db().assignments.find((row: any) => !row.parentId)?.status, { timeout: 15_000 }).toBe("running");
  const step = f.db().assignments.find((row: any) => !row.parentId);
  expect(step).toMatchObject({ goalRunId: card.goalRun.runId, executions: 1 });
  await f.restart("SIGTERM");
  f.open("step");
  await expect.poll(() => f.db().assignments.find((row: any) => row.id === step.id)?.status, { timeout: 30_000 }).toBe("failed");
  expect(f.db().assignments.find((row: any) => row.id === step.id)).toMatchObject({ restarts: 1, result: GOAL_RUN_ENDED });
  await f.settle(1_500);
  expect(f.turns(f.clive.id).map((record: any) => record.planKey)).toEqual([]);
  expect(await f.chips(clive.threadId, RERUN_CHIP)).toHaveLength(0);
  await expect.poll(() => nothingLive(f), { timeout: 15_000 }).toEqual([]);
}), hostTimeout(90_000));

it("a one-on-one goal step still asks the person first when the bot must ask before contacting other bots", () => scenario(async (f) => {
  const mira = await f.bot("Mira", "Leadership");
  const clive = (await f.bots()).find((bot: any) => bot.id === f.clive.id);
  expect((await f.api("PATCH", `/api/bots/${clive.id}`, { approvePeerComms: true, approvalMode: "ask" })).status).toBe(200);
  f.script(clive.id,
    { key: "C-STEP", match: ["R9A-GOAL"], steps: [{ arguments: { title: "Work", bot_ids: [mira.id], message: "R9A-BRIEF: check the export numbers." }, expectError: true }],
      reply: `R9A-ASKED: I asked before contacting Mira.\n${goalDone("Asked first.")}` });
  expect((await sendGoal(f, clive, "R9A-GOAL: have Mira check the export numbers.")).status).toBe(202);
  const asked = async () => (await f.messages(clive.threadId)).find((message: any) => message.card?.tool === "delegate_bot");
  await expect.poll(async () => Boolean(await asked()), { timeout: 30_000 }).toBe(true);
  expect(f.db().assignments.filter((row: any) => row.parentId)).toEqual([]);
  const card = await asked();
  expect((await f.api("POST", `/api/bots/${clive.id}/respond`, { threadId: clive.threadId, requestId: card.card.requestId, behavior: "deny" })).status).toBe(200);
  await expect.poll(async () => (await f.messages(clive.threadId)).find((message: any) => message.kind === "goal.run")?.goalRun?.status, { timeout: 30_000 }).toBe("completed");
  await f.settle(1_000);
  expect(f.db().assignments.filter((row: any) => row.parentId)).toEqual([]);
  expect(f.turns(mira.id)).toEqual([]);
  await expect.poll(() => nothingLive(f), { timeout: 15_000 }).toEqual([]);
}), hostTimeout(90_000));
