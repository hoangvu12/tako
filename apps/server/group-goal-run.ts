import type { GroupGoalRunStatus } from "../../packages/shared/group-goal-run.ts";

export const GROUP_GOAL_MAX_TURNS = 13;
export const GROUP_GOAL_WAIT_MAX_MS = Math.max(1_000, Number(process.env.TAKO_GOAL_WAIT_MAX_MS) || 30 * 60_000);
export const GROUP_GOAL_CONTROL_OPEN = "<tako-goal>";
export const GROUP_GOAL_CONTROL_CLOSE = "</tako-goal>";

export type GroupGoalDecision =
  | { status: "continue"; instruction: string; detail?: string }
  | { status: "completed" | "needs-input" | "blocked"; detail: string };

export interface GoalRunBot {
  id: string;
  name: string;
}

export interface ParsedGroupGoalDecision {
  visibleText: string;
  decision: GroupGoalDecision | null;
}

export function groupGoalCompletionTurnId(
  eventTurnId: string | undefined,
  boundTurnId: string | undefined,
): string | undefined {
  return eventTurnId ?? boundTurnId;
}

const bounded = (value: unknown, max: number): string =>
  typeof value === "string" ? value.trim().slice(0, max) : "";

function visibleCoordinatorText(text: string): string {
  let visible = text;
  for (;;) {
    const closeAt = visible.indexOf(GROUP_GOAL_CONTROL_CLOSE);
    if (closeAt < 0) break;
    const openAt = visible.lastIndexOf(GROUP_GOAL_CONTROL_OPEN, closeAt);
    if (openAt < 0) {
      visible = `${visible.slice(0, closeAt)}${visible.slice(closeAt + GROUP_GOAL_CONTROL_CLOSE.length)}`;
      continue;
    }
    visible = `${visible.slice(0, openAt)}${visible.slice(closeAt + GROUP_GOAL_CONTROL_CLOSE.length)}`;
  }
  const danglingOpen = visible.indexOf(GROUP_GOAL_CONTROL_OPEN);
  if (danglingOpen >= 0) visible = visible.slice(0, danglingOpen);
  return visible.replaceAll(GROUP_GOAL_CONTROL_CLOSE, "").trim();
}

/** The last complete envelope wins, so a quoted example earlier in the reply cannot steer the run. */
export function parseGroupGoalDecision(text: string): ParsedGroupGoalDecision {
  const closeAt = text.lastIndexOf(GROUP_GOAL_CONTROL_CLOSE);
  const openAt = closeAt < 0 ? -1 : text.lastIndexOf(GROUP_GOAL_CONTROL_OPEN, closeAt);
  if (openAt < 0 || closeAt < 0) return { visibleText: visibleCoordinatorText(text), decision: null };

  const visibleText = visibleCoordinatorText(text);
  const payload = text.slice(openAt + GROUP_GOAL_CONTROL_OPEN.length, closeAt).trim();
  try {
    const raw = JSON.parse(payload) as Record<string, unknown>;
    const status = raw.status;
    const detail = bounded(raw.detail, 500);
    if (status === "continue") {
      const instruction = bounded(raw.instruction, 2_000);
      if (!instruction) return { visibleText, decision: null };
      return {
        visibleText,
        decision: { status, instruction, ...(detail ? { detail } : {}) },
      };
    }
    if (status === "completed" || status === "needs-input" || status === "blocked") {
      if (!detail) return { visibleText, decision: null };
      return { visibleText, decision: { status, detail } };
    }
  } catch {
  }
  return { visibleText, decision: null };
}

export function groupGoalCoordinatorInstructions(args: {
  goal: string;
  turn: number;
  maxTurns: number;
  note?: string;
}): string {
  return [
    "You are working alone toward a bounded goal.",
    `Goal: ${args.goal}`,
    `This is turn ${args.turn} of ${args.maxTurns}; ${args.maxTurns - args.turn} turn(s) remain after this one.`,
    ...(args.note ? [`Harness note: ${args.note}`] : []),
    "Use the conversation as the progress ledger. Do the next concrete piece of work now, then decide whether the goal is genuinely complete, needs the human, is blocked, or needs another turn.",
    "Do not continue merely to generate discussion. Do not claim completion unless the requested deliverable or answer is present in the conversation.",
    "Write a brief human-facing update or final answer, then end with exactly one private control envelope on its own line.",
    `${GROUP_GOAL_CONTROL_OPEN}{"status":"continue","instruction":"Your next step","detail":"Short progress note"}${GROUP_GOAL_CONTROL_CLOSE}`,
    `Or use status "completed", "needs-input", or "blocked" with a non-empty "detail" and omit instruction.`,
    "Never mention, quote, or explain the control envelope in your human-facing text.",
  ].join("\n");
}

export function groupGoalAssignmentKey(instruction: string): string {
  return instruction.trim().toLocaleLowerCase().replace(/\s+/g, " ");
}

export type GoalStepOutcome =
  | "settled"
  | "provider_failed"
  | "dispatch_failed"
  | "stalled"
  | "cancelled"
  | "busy"
  | "unavailable";

export interface GoalStepResult {
  ran: boolean;
  replyText: string;
  outcome?: GoalStepOutcome;
  stopReason?: string | null;
}

export type GoalRunEnd = Exclude<GroupGoalRunStatus, "working">;

export interface GoalRunDeps {
  run: { goal: string; turnCount: number; maxTurns: number; finished: boolean };
  bot: GoalRunBot;
  cancelled(): boolean;
  /** One turn of the bot; it counts against the run's turns once the bot is claimed. */
  step(instructions: string): Promise<GoalStepResult>;
  finish(status: GoalRunEnd, detail: string): void;
  progress(detail: string): void;
}

const TRANSIENT_STEP: ReadonlySet<GoalStepOutcome | undefined> = new Set(["provider_failed", "dispatch_failed", "stalled"]);

async function stepOnceRetried(deps: GoalRunDeps, instructions: string): Promise<GoalStepResult> {
  const first = await deps.step(instructions);
  if (!TRANSIENT_STEP.has(first.outcome) || deps.cancelled()) return first;
  deps.progress(`${deps.bot.name}'s turn did not settle (${first.outcome!.replace("_", " ")}): retrying once.`);
  return deps.step(instructions);
}

export async function runGoalRun(deps: GoalRunDeps): Promise<void> {
  const { run, bot } = deps;
  const assignmentCounts = new Map<string, number>();
  let note: string | undefined;
  while (!deps.cancelled() && run.turnCount < run.maxTurns) {
    const turn = run.turnCount + 1;
    const result = await stepOnceRetried(deps, groupGoalCoordinatorInstructions({
      goal: run.goal,
      turn,
      maxTurns: run.maxTurns,
      note,
    }));
    note = undefined;
    if (deps.cancelled()) return;
    if (result.outcome === "unavailable") {
      deps.finish("blocked", `${bot.name} is not available.`);
      return;
    }
    if (result.outcome === "busy") {
      deps.finish("blocked", `${result.stopReason ?? `${bot.name} stayed busy`}: send the goal again when they are free.`);
      return;
    }
    if (!result.ran || result.outcome !== "settled") {
      const reason = result.stopReason?.trim().slice(0, 120);
      deps.finish("failed", `${bot.name} could not complete the coordination step${reason ? `: ${reason}` : ""}.`);
      return;
    }

    const decision = parseGroupGoalDecision(result.replyText).decision;
    if (!decision) {
      deps.finish("blocked", `${bot.name} did not provide a valid next-step decision.`);
      return;
    }
    if (decision.status !== "continue") {
      deps.finish(decision.status, decision.detail);
      return;
    }
    if (run.turnCount >= run.maxTurns) break;
    const key = groupGoalAssignmentKey(decision.instruction);
    const repeated = (assignmentCounts.get(key) ?? 0) + 1;
    assignmentCounts.set(key, repeated);
    if (repeated >= 3) {
      deps.finish("blocked", "The same next step came up three times without resolving the goal.");
      return;
    }
    note = `Your next step: ${decision.instruction}`;
  }

  if (!deps.cancelled() && !run.finished) {
    deps.finish("limit-reached", `Paused at the ${run.maxTurns}-turn safety limit. Send the goal again to continue with a fresh bounded run.`);
  }
}
