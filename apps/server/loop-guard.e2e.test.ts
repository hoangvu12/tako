import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vite-plus/test";

import { launchVerificationServer, runControlTako } from "../../scripts/control-tako.ts";
import { failedTurnCause } from "../../packages/shared/failed-turn.ts";
import { lastNonReceipt } from "../web/src/lib/receipts.ts";
import { openSse } from "./testing/sse.ts";

const CALLS = 12;
const NOTE = "[Tako app: this exact call has failed the same way 5 times in a row: “Bash: git status”. Change approach, or stop and report what is blocking.]";
const STOPPED = "the same call failed the same way 10 times in a row: “Bash: git status”, so the turn was stopped";
const OUTPUT = "fatal: not a git repository (or any of the parent directories): .git";

it("leaves a stuck turn alone when off; on, tells it at 5 in a row and stops it only with a stop count set", async () => {
  const scratch = mkdtempSync(join(tmpdir(), "tako-loop-guard-"));
  const gate = join(scratch, "finish");
  const received = join(scratch, "steer-received");
  const fixture = await launchVerificationServer({
    FAKE_CLAUDE_MODE: "slow",
    FAKE_CLAUDE_SLOW_FINISH_GATE: gate,
    FAKE_CLAUDE_STEER_RECEIVED: received,
    FAKE_CLAUDE_TOOL_CALLS: JSON.stringify(Array.from({ length: CALLS }, () => ({ name: "Bash", input: { command: "git status" }, ok: false, output: OUTPUT }))),
  }).catch((error) => {
    rmSync(scratch, { recursive: true, force: true });
    throw error;
  });
  const control = (args: string[]) => runControlTako([...args, "--url", fixture.info.url]) as Promise<any>;
  const api = async (method: string, path: string, body?: unknown) => {
    const response = await fetch(`${fixture.info.url}${path}`, {
      method, headers: { "content-type": "application/json", origin: fixture.info.url },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const result = await response.json() as any;
    expect(response.ok, JSON.stringify(result)).toBe(true);
    return result;
  };
  const messages = async (threadId: string) => (await api("GET", `/api/threads/${threadId}/messages?limit=200`)).messages as any[];
  const stream = await openSse(`${fixture.info.url}/api/events`, { origin: fixture.info.url });
  const rows = (threadId: string) => [...new Map(stream.frames
    .filter((frame) => frame.kind === "message" && frame.threadId === threadId && frame.message?.id)
    .map((frame) => [frame.message.id as string, frame.message])).values()];
  const toolRows = (threadId: string) => rows(threadId).filter((row) => row.kind === "activity" && row.tool?.name === "Bash");
  const row = (threadId: string, matches: (message: any) => boolean) =>
    stream.until((frame) => frame.kind === "message" && frame.threadId === threadId && matches(frame.message ?? {}), 90_000);
  const settled = async (bot: { id: string; thread: string }) => {
    const done = await stream.until((frame) => frame.kind === "runtime" && frame.event?.threadId === bot.thread && frame.event.type === "turn.completed", 90_000);
    const at = stream.frames.indexOf(done);
    await stream.until((frame) => frame.kind === "bot" && frame.bot?.id === bot.id && frame.bot.busy === false && stream.frames.indexOf(frame) > at, 90_000);
    return done.event as { ok: boolean; stopReason?: string | null };
  };
  const start = async (name: string, calls = CALLS) => {
    const { bot } = await control(["new-bot", "--name", name]);
    expect((await control(["send", "--bot", bot.id, "--task", bot.activeTaskId, "--text", "go"])).success).toBe(true);
    await stream.until(() => toolRows(bot.activeTaskId).length >= calls, 90_000);
    return { id: bot.id as string, thread: bot.activeTaskId as string };
  };
  const names = (list: any[]) => list.filter((message) => message.kind === "activity").map((message) => message.tool?.name as string);
  const isReply = (message: any) => message.role === "bot" && message.kind === "text" && String(message.text).startsWith("reply to:");

  try {
    const quiet = await start("Quiet");
    writeFileSync(gate, "ok");
    const untouched = await row(quiet.thread, isReply);
    expect(untouched.message.text).toMatch(/^reply to: [\s\S]*go$/);
    expect(untouched.message.text).not.toContain("steered");
    expect(existsSync(received)).toBe(false);
    expect(await settled(quiet)).toMatchObject({ ok: true });
    expect(names(await messages(quiet.thread)).filter((name) => name !== "Bash")).toEqual([]);
    rmSync(gate);

    await api("PATCH", "/api/config", { loopGuard: { enabled: true } });
    const told = await start("Told");
    await vi.waitFor(() => {
      if (!existsSync(received)) throw new Error("waiting for the engine to read the note");
    }, { timeout: 60_000, interval: 50 });
    writeFileSync(gate, "ok");
    const reply = await row(told.thread, isReply);
    expect(reply.message.text.split(" + steered: ")).toEqual([expect.stringMatching(/^reply to: [\s\S]*go$/), NOTE]);
    expect(await settled(told)).toMatchObject({ ok: true });
    const toldRows = await messages(told.thread);
    expect(toldRows.filter((message) => message.role === "user").map((message) => message.text)).toEqual(["go"]);
    expect(names(toldRows).filter((name) => name !== "Bash")).toEqual([]);
    rmSync(gate);
    rmSync(received);

    await api("PATCH", "/api/config", { loopGuard: { stopAt: 10 } });
    const stopped = await start("Stopped", 10);
    await row(stopped.thread, (message) => message.tool?.name === `error: ${STOPPED}`);
    expect(await settled(stopped)).toMatchObject({ ok: false });
    const stoppedRows = await messages(stopped.thread);
    const failed = stoppedRows.filter((message) => failedTurnCause(message.tool?.name ?? "") !== null);
    expect(failed.map((message) => failedTurnCause(message.tool.name))).toEqual([STOPPED]);
    expect(names(stoppedRows).filter((name) => name !== "Bash").join("\n")).not.toContain("not a git repository");
    expect(stoppedRows.some(isReply)).toBe(false);
    expect(lastNonReceipt(stoppedRows)?.id).toBe(failed[0].id);
    expect((await api("GET", "/api/bots")).bots.find((bot: any) => bot.id === stopped.id).busy).toBe(false);

    const logged = (thread: string) => readFileSync(fixture.info.logPath, "utf8").split("\n")
      .filter((line) => line.startsWith("[loop-guard] ") && line.includes(`thread=${thread} `));
    expect(logged(quiet.thread)).toEqual([]);
    expect(logged(told.thread)).toEqual([`[loop-guard] steer sent: thread=${told.thread} failures-in-a-row=5`]);
    // the note for the stopped turn was on its way when the turn was stopped:
    // whichever way that went, it is said once
    await vi.waitFor(() => {
      expect(logged(stopped.thread).filter((line) => line.startsWith("[loop-guard] steer "))).toHaveLength(1);
    }, { timeout: 30_000, interval: 50 });
    expect(logged(stopped.thread)).toContain(`[loop-guard] stop sent: thread=${stopped.thread} failures-in-a-row=10`);
    expect(readFileSync(fixture.info.logPath, "utf8").split("\n").filter((line) => line.startsWith("[loop-guard] ")).join("\n")).not.toContain("git status");
  } finally {
    stream.close();
    await fixture.close();
    rmSync(scratch, { recursive: true, force: true });
  }
}, 300_000);
