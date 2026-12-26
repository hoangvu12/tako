import { failedTurnRow } from "../failed-turn-row.ts";
import { nameIsCommand } from "../../../packages/shared/tool-name.ts";
import type { RuntimeEvent, SteerOutcome } from "../contracts.ts";
import { quoteInNote } from "../peer-provenance.ts";
import { RepeatDetector, callKey, toolItemKey } from "../repeat-detector.ts";
import { RepeatStreak, failureDigest } from "../repeat-streak.ts";
import { SAME_ANSWER_AT, SameAnswers, sameAnswerNote } from "../same-answers.ts";
import { COMMAND_SUMMARY_MAX, previewIsPartial } from "../tool-summary.ts";
import { COUNT_MAX, COUNT_MIN, type LoopGuardConfig } from "./loop-guard-config.ts";

export interface LoopGuardSettings {
  enabled: boolean;
  steerAt: number;
  stopAt?: number;
}

export const DEFAULT_STEER_AT = 5;

export function loopGuardSettings(cfg: { loopGuard?: LoopGuardConfig }, env: NodeJS.ProcessEnv = process.env): LoopGuardSettings {
  const fromEnv = env.TAKO_LOOP_GUARD_STOP_AT?.trim();
  const parsed = fromEnv ? Number(fromEnv) : NaN;
  const stopAt = Number.isInteger(parsed) && parsed >= COUNT_MIN && parsed <= COUNT_MAX ? parsed : cfg.loopGuard?.stopAt ?? undefined;
  return {
    enabled: env.TAKO_LOOP_GUARD === "1" || cfg.loopGuard?.enabled === true,
    steerAt: cfg.loopGuard?.steerAt ?? DEFAULT_STEER_AT,
    ...(stopAt === undefined ? {} : { stopAt }),
  };
}

export function correctiveRounds(cfg: { loopGuard?: LoopGuardConfig }, env: NodeJS.ProcessEnv = process.env): number | undefined {
  return loopGuardSettings(cfg, env).enabled ? cfg.loopGuard?.correctiveRounds : undefined;
}

type ActivityTool = { name: string; ok: false };

export interface LoopGuardDeps {
  settings(): LoopGuardSettings;
  append(threadId: string, tool: ActivityTool): void;
  live(threadId: string): boolean;
  waiting(threadId: string): boolean;
  canSteer(threadId: string): boolean;
  steer(threadId: string, note: string): Promise<SteerOutcome>;
  interrupt(threadId: string, cause: string): Promise<unknown>;
  /** Never given the command: its text may hold a credential. */
  log?(line: string): void;
}

export interface LoopGuard {
  onEvent(event: RuntimeEvent): void;
  settle(threadId: string): void;
}

const NOTICE_AT = [5, 10, 20] as const;
const MAX_CALLS_PER_TURN = 256;
const CALL_QUOTE_MAX = 160;

interface CountedCall {
  key: string;
  tool: string;
  args: string;
}

const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();

function shown(key: string | null): CountedCall | null {
  if (!key) return null;
  const [tool, ...rest] = key.split(":");
  return { key, tool: tool!, args: rest.join(":") };
}

type ToolStart = Extract<RuntimeEvent, { type: "item.started" }>;

function countedCall(event: RuntimeEvent): CountedCall | null {
  if (event.type === "request.opened" && event.requestType === "permission") return shown(callKey(event.tool, event.summary));
  if (event.type !== "item.started" || event.itemType !== "tool") return null;
  const key = toolItemKey(event.title, event.input);
  return key ? { key, tool: "tool", args: (event.title ?? "").trim() } : null;
}

function shellCall(event: ToolStart): CountedCall | null | undefined {
  const { summary, input } = event;
  const command = summary === undefined ? "" : oneLine(summary);
  if (summary === undefined || !command) return undefined;
  const cut = input !== undefined ? previewIsPartial(input) : summary.length >= COMMAND_SUMMARY_MAX || previewIsPartial(summary);
  if (cut) return null;
  const title = oneLine(event.title ?? "");
  const key = callKey("tool", [title, command, input ?? ""].filter(Boolean).join(" "));
  // Codex and ACP title a shell call with the command itself.
  return key ? { key, tool: !title || nameIsCommand(title) ? "tool" : title, args: command } : null;
}

/** Secrets masked before the cut, and no bracket or quote that could close the harness's note early. */
function quoted(call: CountedCall): string {
  return `“${quoteInNote(`${call.tool}: ${call.args}`, CALL_QUOTE_MAX).replace(/[“”]/g, '"')}”`;
}

function loopNote(call: string, streak: number): string {
  return `[Tako app: this exact call has failed the same way ${streak} times in a row: ${call}. Change approach, or stop and report what is blocking.]`;
}

function loopCause(call: string, streak: number): string {
  return `the same call failed the same way ${streak} times in a row: ${call}, so the turn was stopped`;
}

export function createLoopGuard(deps: LoopGuardDeps): LoopGuard {
  const repeats = new RepeatDetector({ thresholds: NOTICE_AT, maxKeysPerThread: MAX_CALLS_PER_TURN });
  const streaks = new RepeatStreak<CountedCall>({ maxPending: MAX_CALLS_PER_TURN });
  const sameAnswers = new SameAnswers();
  const toolOf = new Map<string, string>();
  const acted = new Map<string, { stopped: boolean; steered: Set<string> }>();
  const turnOf = new Map<string, string>();
  const log = (what: string, threadId: string, streak: number) =>
    (deps.log ?? console.info)(`[loop-guard] ${what}: thread=${threadId} failures-in-a-row=${streak}`);

  const startOver = (threadId: string) => {
    streaks.settle(threadId);
    acted.delete(threadId);
  };

  const settle = (threadId: string) => {
    repeats.settle(threadId);
    sameAnswers.settle(threadId);
    for (const key of toolOf.keys()) if (key.startsWith(`${threadId}\n`)) toolOf.delete(key);
    startOver(threadId);
    turnOf.delete(threadId);
  };

  const steer = (threadId: string, note: string, streak: number) => {
    // One attempt: an indeterminate or failed steer may have been delivered, and a second could land twice.
    try {
      void Promise.resolve(deps.steer(threadId, note)).then(
        (outcome) => log(outcome === "steered" ? "steer sent" : `steer ${outcome}`, threadId, streak),
        () => log("steer rejected", threadId, streak),
      );
    } catch {
      log("steer rejected", threadId, streak);
    }
  };

  const stop = (threadId: string, cause: string, streak: number) => {
    let stopping: Promise<unknown>;
    try {
      stopping = Promise.resolve(deps.interrupt(threadId, cause));
    } catch {
      return log("stop not sent", threadId, streak);
    }
    log("stop sent", threadId, streak);
    deps.append(threadId, failedTurnRow(cause));
    void stopping.catch(() => log("stop rejected", threadId, streak));
  };

  const act = (threadId: string, call: CountedCall, streak: number, settings: LoopGuardSettings) => {
    const { stopAt } = settings;
    if (streak < Math.min(settings.steerAt, stopAt ?? settings.steerAt)) return;
    let turn = acted.get(threadId);
    if (turn?.stopped || !deps.live(threadId) || deps.waiting(threadId)) return;
    if (!turn) acted.set(threadId, (turn = { stopped: false, steered: new Set() }));
    if (stopAt !== undefined && streak >= stopAt) {
      turn.stopped = true;
      stop(threadId, loopCause(quoted(call), streak), streak);
      return;
    }
    if (turn.steered.has(call.key) || turn.steered.size >= MAX_CALLS_PER_TURN || !deps.canSteer(threadId)) return;
    turn.steered.add(call.key);
    steer(threadId, loopNote(quoted(call), streak), streak);
  };

  const onEvent = (event: RuntimeEvent) => {
    const { threadId } = event;
    if (event.type === "turn.completed" || event.type === "session.exited") return settle(threadId);
    if (event.type === "turn.started") {
      startOver(threadId);
      sameAnswers.settle(threadId);
      if (event.turnId === undefined) turnOf.delete(threadId);
      else turnOf.set(threadId, event.turnId);
      return;
    }

    const counted = countedCall(event);
    if (counted) {
      const { threshold } = repeats.record(threadId, counted.key);
      if (threshold) {
        const { tool, args } = counted;
        deps.append(threadId, { name: `Same call repeated ${threshold}× (${tool}: ${args.slice(0, 80)}${args.length > 80 ? "…" : ""}), it may be stuck`, ok: false });
      }
    }

    if ((event.type !== "item.started" && event.type !== "item.completed") || event.itemType !== "tool") return;
    if (event.type === "item.started" && shellCall(event) === undefined) {
      sameAnswers.started(threadId, event.itemId, event.title, event.input);
      if (event.itemId) toolOf.set(`${threadId}\n${event.itemId}`, (event.title ?? "a tool").trim());
    } else if (event.type === "item.completed") {
      const label = toolOf.get(`${threadId}\n${event.itemId}`);
      toolOf.delete(`${threadId}\n${event.itemId}`);
      if (sameAnswers.completed(threadId, event.itemId, event.output) && label && deps.live(threadId) && !deps.waiting(threadId) && deps.canSteer(threadId)) {
        steer(threadId, sameAnswerNote(label), SAME_ANSWER_AT);
      }
    }
    const settings = deps.settings();
    if (!settings.enabled) return streaks.settle(threadId);
    if (event.turnId !== undefined && turnOf.get(threadId) !== event.turnId) {
      startOver(threadId);
      turnOf.set(threadId, event.turnId);
    }
    if (event.type === "item.started") {
      const call = shellCall(event);
      if (call !== undefined) streaks.started(threadId, event.itemId, call);
      return;
    }
    const run = streaks.completed(threadId, event.itemId, failureDigest(event.ok, event.output));
    if (run) act(threadId, run.call, run.streak, settings);
  };

  return { onEvent, settle };
}
