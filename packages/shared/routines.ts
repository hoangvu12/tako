/** Routine wire shapes: the routine and run records as they ride the REST
 * snapshot and the `routine` / `routine.run` live frames. */
import type { MissingDevices } from "./device-link.ts";
import type { LimitResetSchedule, LimitResetScheduleInput } from "./limit-reset.ts";
import type { RoutineCronSchedule } from "./routine-schedule.ts";
import type { ModelSelection } from "./wire.ts";

export interface RoutineIntervalWindow {
  start: string;
  end: string;
}

/** The longest catch-up window a routine may set: 7 days. */
export const MAX_CATCH_UP_MINUTES = 10_080;
/** A routine's run limit and late-start window, without the ones it does not set. */
export const runMinutesOf = ({ timeoutMinutes, catchUpMinutes }: { timeoutMinutes?: number | null; catchUpMinutes?: number | null }) => ({
  ...(timeoutMinutes == null ? {} : { timeoutMinutes }),
  ...(catchUpMinutes == null ? {} : { catchUpMinutes }),
});

export type RoutineSchedule =
  | RoutineCronSchedule
  | LimitResetSchedule
  | { type: "once"; at: number }
  | { type: "daily"; time: string; weekdays: number[] }
  | {
    type: "interval";
    everyMinutes: number;
    anchorAt: number;
    /** Local weekdays (Sunday = 0). Missing means every day. */
    weekdays?: number[];
    /** Local wall-clock window. Missing means all day. */
    window?: RoutineIntervalWindow;
    /** Inclusive epoch-millisecond cutoff. Missing means never. */
    endsAt?: number;
  };

export type RoutineScheduleInput =
  | Extract<RoutineSchedule, { type: "once" | "daily" | "cron" }>
  | LimitResetScheduleInput
  | {
    type: "interval";
    everyMinutes: number;
    anchorAt: number;
    /** `null` explicitly restores the every-day default on updates. */
    weekdays?: number[] | null;
    /** `null` explicitly restores the all-day default on updates. */
    window?: RoutineIntervalWindow | null;
    /** `null` explicitly removes an existing end date on updates. */
    endsAt?: number | null;
  };

export type RoutineRunOn = "here" | "cloud";

export type RoutineTarget = "bot" | "room-goal";
export type RoutineGoalStatus =
  | "completed"
  | "needs-input"
  | "blocked"
  | "limit-reached"
  | "stopped"
  | "failed";

export interface RoutineContextAttachment {
  id: string;
  kind: "file" | "image";
  name: string;
  path: string;
  size: number;
}

/** "webhook": an outside event, which runs as nobody's work. */
export type RoutineRunTrigger = "schedule" | "manual" | "webhook" | "startup";

/** A check a routine runs on each tick before any AI turn, in plain code: `calendar` reads the next 36 hours, `mail`
 * new inbox mail since the last check, `runs` other routines' finished runs, `probe` one public page, feed or price, or
 * what a script returns (`Routine.probe`). Nothing new means no AI turn. */
export type RoutineCheck = "calendar" | "mail" | "runs" | "probe";
export const ROUTINE_CHECKS: readonly RoutineCheck[] = ["calendar", "mail", "runs", "probe"];

/** What a `probe` check reads: a page's words (or only the part `selector` names), a feed's newest items, the first
 * price on a page, or what the script in `code` returns: the same kind of script a bot runs in a chat, on Tako's own
 * tools. What it returns is compared with the last time; nothing, "" or [] is nothing new. */
export interface RoutineProbe {
  kind: "page" | "feed" | "price" | "script" | "event";
  url: string;
  /** page only: `#id`, `.class`, `tag`, `tag#id` or `tag.class`; the first element it names. */
  selector?: string;
  /** script only: what it returns, unless nothing, becomes the bot's reply as written, with no AI turn. */
  post?: true;
  /** script only: a file in the bot's own folder (workspaces/<bot>) that Tako writes each new output to, never a path
   * outside it. */
  saveTo?: string;
  /** script only, with `saveTo`: add each output to the end of the file (it keeps the newest 1 MB) instead of replacing it. */
  saveMode?: "append";
  code?: string;
  /** script only: what it looks for, in the person's words, as the routine's page shows it. */
  says?: string;
  event?: RoutineAppEvent;
}

export interface RoutineAppEvent {
  app: string;
  name: string;
  account?: string;
  input?: Record<string, unknown>;
  /** Only events with these words somewhere in them. */
  filter?: string;
  /** "When a pull request opens", in the person's language. */
  says: string;
  /** Its settings in the app's own words, as the routine's page shows them. */
  shown?: { label: string; value: string; /** The setting to choose anew, where the app lists what it can be. */ field?: string }[];
}

export const appsInCode = (code: string): string[] => [...new Set([...code.matchAll(/\bapp(?:\(\s*|["']?\s*:\s*)(["'`])([\w-]+)\1/g)].map((match) => match[2]!))];

export function computersInCode(code: string): { named: string[]; own: boolean } {
  const named = new Set<string>();
  let own = false;
  for (const call of code.split(/\brun_command\b/).slice(1)) {
    const device = /[{,]\s*["']?device["']?\s*(?::\s*(?:(["'`])([^"'`$]+)\1|([\w$]+))|(?=[,}]))/.exec(call);
    if (!device) {
      own ||= /^["'`]\s*,\s*\{/.test(call);
      continue;
    }
    const variable = (device[3] ?? "device").replaceAll("$", "\\$");
    const assigned = [...code.matchAll(new RegExp(`(?<![\\w$.])${variable}\\s*=(?![=>])\\s*(?:(["'\`])([^"'\`$]+)\\1)?`, "g"))].map((match) => match[2]);
    const name = device[2] ?? (new Set(assigned).size === 1 ? assigned[0] : undefined);
    if (name) named.add(name);
  }
  return { named: [...named], own };
}

/** The most routines a routine reads from or runs after. */
export const MAX_CHAIN_LINKS = 5;
/** How many routine-to-routine or routine-to-bot steps one chain may take before it stops: the run that would be one
 * more starts nothing. */
export const MAX_CHAIN_HOPS = 4;

/** How a routine works with other routines and bots (Hermes Agent's `context_from` and `bot-chat` delivery). */
export interface RoutineChain {
  /** Routines of this bot (or of bots it may set up) whose latest report each run reads first. */
  readFrom?: string[];
  /** Routines whose finished runs start this one: its `runs` check, limited to them. A run that said nothing new starts
   * nothing. */
  after?: string[];
  /** Each report also goes to another bot, whose chat gets it as a new turn. */
  handTo?: { botId: string };
}

/** One of a routine's last runs as its strip shows them: `ok` did something, `quiet` fired and found nothing new,
 * `failed` went wrong, `missed` never fired. Oldest first. */
export interface RoutineStripEntry {
  at: number;
  /** `skipped`: held back by the account's weekly limit, which is no failure. */
  outcome: "ok" | "quiet" | "failed" | "missed" | "skipped";
  /** Re-ran once, free, after an update was rolled back. */
  rerun?: true;
}

export interface RoutineCheckTick { at: number; outcome: "quiet" | "failed" }

/** `minute-or-now` would be right away with instant events on; `waits` can't start at all without it. */
export type RoutineStarts = "now" | "minute" | "minute-or-now" | "waits";

/** The fields a routine carries for quiet checks. */
export interface RoutineQuietFields {
  probe?: RoutineProbe;
  /** How soon an app event starts it, built for the client. */
  starts?: RoutineStarts;
  scriptRemoved?: true;
  /** Its checks' last ticks that started no run, newest last, at most seven: nothing new, or a read that failed. */
  ticks?: RoutineCheckTick[];
  /** Its last seven outcomes, built for the client. */
  strip?: RoutineStripEntry[];
}

/** The same, as a create or update asks for them: `null` removes one on updates; omission preserves it. */
export interface RoutineQuietInput {
  probe?: RoutineProbe | null;
}

/** What a routine's runs may do. `read-and-draft`: read Gmail and Google Calendar and write reply drafts; every other
 * tool is refused outright, never turned into a card. Missing means the bot's own level. */
export type RoutineAccess = "read-and-draft";

/** `cap`: it, or its bot, reached the weekly cap set on it; `failures`: its last runs failed the same way. */
export type RoutinePause = { by: "cap"; capUsd: number; at: number } | { by: "failures"; error: string; at: number };

/** What a finished run left in the chat it reports to: nothing, because it
 * found nothing to tell; a report waiting for a turn there to end; or the bot
 * message it wrote. */
export type RoutineRunReport =
  | { state: "quiet" }
  | { state: "pending" }
  | { state: "posted"; threadId: string; messageId: string };

export type RoutineStop = "said-no" | "not-answered";

export type RoutineRunStatus =
  | "queued"
  | "running"
  | "waiting"
  | "completed"
  | "failed"
  | "cancelled"
  | "missed";

/** Why a run started a second time by itself: its engine stalled, Tako
 * restarted while it ran, the provider rate-limited it or failed for a moment,
 * it waited for its engine's usage limit to reset, or it failed some other way.
 * A run gets one. */
export type RoutineRetryCause = "stalled" | "restarted" | "rate_limited" | "provider" | "usage_limit" | "failed";

/** The statuses both failure indicators count: a run that went wrong and has
 * not been acknowledged. */
export const ROUTINE_PROBLEM_STATUSES: readonly RoutineRunStatus[] = ["failed", "missed"];

export function isRoutineProblemRun(run: { status: RoutineRunStatus }): boolean {
  return ROUTINE_PROBLEM_STATUSES.includes(run.status);
}

/** A one-time routine whose time has passed, with no run of it still to come or under way: a bot's list of routines leaves
 * it out (its runs, missed or failed ones too, stay in history). */
export function isPassedOnceRoutine(
  routine: { id: string; schedule: RoutineSchedule },
  runs: readonly { routineId: string; status: RoutineRunStatus }[],
  now: number,
): boolean {
  if (routine.schedule.type !== "once" || routine.schedule.at > now) return false;
  return !runs.some((run) => run.routineId === routine.id && (run.status === "queued" || run.status === "running" || run.status === "waiting"));
}

/** A passed one-time routine whose last run did not fail unseen: done, so it may be removed. */
export function isSpentOnceRoutine(
  routine: { id: string; schedule: RoutineSchedule },
  runs: readonly { routineId: string; status: RoutineRunStatus; createdAt: number; seenAt?: number }[],
  now: number,
): boolean {
  if (!isPassedOnceRoutine(routine, runs, now)) return false;
  const own = runs.filter((run) => run.routineId === routine.id);
  const latest = own.reduce<(typeof own)[number] | undefined>((last, run) => (!last || run.createdAt > last.createdAt ? run : last), undefined);
  return !latest || !isRoutineProblemRun(latest) || latest.seenAt !== undefined;
}

export interface Routine extends RoutineQuietFields {
  id: string;
  name: string;
  prompt: string;
  target: RoutineTarget;
  botId: string;
  runOn: RoutineRunOn;
  /** The AI its runs use. Absent: its bot's, or the conversation's own when a run continues one. */
  modelSelection?: Pick<ModelSelection, "instanceId" | "model">;
  /** Its runs' backups, in order. Absent: the bot's (or the conversation's); empty: No backup. */
  fallback?: Array<{ instanceId: string; model: string }>;
  enabled: boolean;
  schedule: RoutineSchedule;
  durationMinutes: number;
  /** Optional wall-clock safety limit. Missing means the run is unlimited. */
  timeoutMinutes?: number;
  /** Cron, daily and interval routines: how many minutes after its time a missed run may still start. 0 never starts late.
   * Missing means 12 hours. */
  catchUpMinutes?: number;
  overlap?: "skip" | "queue";
  /** Each run starts with the previous run's report. */
  continuity?: boolean;
  /** Also run once each time Tako starts. */
  runOnStartup?: boolean;
  watch?: "once" | "repeating";
  checks?: RoutineCheck[];
  access?: RoutineAccess;
  chain?: RoutineChain;
  /** When its checks last read everything and found nothing for the AI. */
  checkedAt?: number;
  /** A plain sentence while its checks cannot read an app, so a failed read never looks like nothing new. */
  checkTrouble?: string;
  /** The next time its checks have something to do on time (a reminder, meeting prep): only this may keep the
   * computer awake or wake a sleeping Cloud. */
  wakeAt?: number;
  skippedRuns?: number;
  lastSkippedAt?: number;
  failureStreak?: number;
  /** Runs that finished in the last seven days, and how many of them completed. */
  weekRuns?: { ok: number; total: number };
  /** A plain sentence when the routine names a path that cannot exist on the computer that runs it. */
  warning?: string;
  /** Set while Tako keeps it paused because the person was away; turning it on or off clears it. */
  pausedAway?: true;
  /** Why Tako turned it off by itself; gone once it is turned back on. */
  pausedFor?: RoutinePause;
  attachments?: RoutineContextAttachment[];
  sourceThreadId?: string;
  resultsThreadId?: string;
  nextRunAt: number | null;
  createdAt: number;
  updatedAt: number;
}

export interface RoutineRun {
  id: string;
  routineId: string;
  routineName: string;
  prompt?: string;
  durationMinutes?: number;
  timeoutMinutes?: number;
  attachments?: RoutineContextAttachment[];
  target: RoutineTarget;
  goalStatus?: RoutineGoalStatus;
  botId: string;
  runOn: RoutineRunOn;
  scheduledFor: number;
  status: RoutineRunStatus;
  manual: boolean;
  /** A test: outbound actions are refused and become drafts in its reply. */
  dryRun?: true;
  triggerSource?: RoutineRunTrigger;
  /** "app": a connected-app event started it; "wait": a wait's follow-up did; "routine": another bot's routine handed it
   * its report (RoutineChain.handTo). triggerSource is then "webhook" (an outside event). */
  eventSource?: "app" | "wait" | "job" | "routine";
  webhookId?: string;
  deliveryId?: string;
  /** The conversation a goal run works in. */
  executionThreadId?: string;
  sourceThreadId?: string;
  resultsThreadId?: string;
  threadId?: string;
  startedAt?: number;
  finishedAt?: number;
  output?: string;
  error?: string;
  /** On a missed run: the account's weekly limit skipped it. */
  weeklyLimit?: true;
  /** Its script stopped, without waking the bot, at a step the person said no to or left unanswered. */
  stopped?: RoutineStop;
  /** A failed run whose reply still came back: only a step it ran failed or wasn't allowed. */
  partial?: boolean;
  /** Set when the run used its one automatic second start, and why. */
  retried?: RoutineRetryCause;
  /** Concise, redacted question or approval reason while status is waiting,
   * or why a queued run starts later. */
  attention?: string;
  cost?: number | null;
  denials?: string[];
  report?: RoutineRunReport;
  access?: RoutineAccess;
  /** The items its routine's checks handed this run, so they are kept or released once it ends. */
  checkKey?: string;
  /** How many routine or bot steps down a chain this run is (RoutineChain); missing means it started one. */
  chainHops?: number;
  /** Set by trigger action=again: the run that set this one to run, and how many such runs in a row it is. */
  againOf?: string; againHops?: number;
  createdAt: number;
  seenAt?: number;
}

/** A run as the app gets it, in `GET /api/routines?since=` and in the `routine.run` frame. */
export type AppRoutineRun = Omit<RoutineRun, "prompt" | "attachments">;

export interface RoutineInput extends RoutineQuietInput {
  name: string;
  prompt: string;
  target?: RoutineTarget;
  botId: string;
  runOn?: RoutineRunOn;
  /** `null` goes back to the bot's AI; omission preserves it on updates. */
  modelSelection?: Pick<ModelSelection, "instanceId" | "model"> | null;
  /** `null` goes back to the bot's backups, `[]` is No backup; omission preserves them on updates. */
  fallback?: Array<{ instanceId: string; model: string }> | null;
  enabled?: boolean;
  schedule: RoutineScheduleInput;
  durationMinutes?: number;
  /** `null` explicitly removes the limit; omission preserves it on updates. */
  timeoutMinutes?: number | null;
  /** `null` removes the window, back to the 12-hour default; omission preserves it on updates. */
  catchUpMinutes?: number | null;
  overlap?: "skip" | "queue";
  /** Each run starts with the previous run's report. */
  continuity?: boolean;
  runOnStartup?: boolean;
  /** `null` explicitly removes them on updates; omission preserves them. */
  checks?: RoutineCheck[] | null;
  access?: RoutineAccess | null;
  /** `null` removes every link on updates; omission preserves them. */
  chain?: RoutineChain | null;
  attachments?: RoutineContextAttachment[];
  /** Omission preserves routing; null resets it to the bot's main thread. */
  resultsThreadId?: string | null;
}

export const STRIP_RUNS = 7;
/** A run the self-cap stopped (apps/server/routine-self-cap.ts): cancelled, but its strip shows it as failed. */
export const SELF_CAP_STOP = "Stopped at 3 times its usual cost";

function stripOutcome(run: Pick<RoutineRun, "status" | "report" | "error">): RoutineStripEntry["outcome"] | null {
  if (run.status === "completed") return run.report?.state === "quiet" ? "quiet" : "ok";
  if (run.status === "failed") return "failed";
  if (run.status === "missed") return "missed";
  if (run.status === "cancelled" && run.error?.startsWith(SELF_CAP_STOP)) return "failed";
  return null;
}

/** A routine's last seven outcomes, oldest first: its finished runs (not tests) and its checks' ticks. The server sends
 * it on the routine; the app builds it again from the runs it holds, so it moves the moment a run ends. */
export function runStrip(runs: readonly RoutineRun[], routine: Pick<Routine, "id" | "ticks">, rerun: (runId: string) => boolean = () => false,
  skipped: (runId: string) => boolean = () => false): RoutineStripEntry[] {
  const entries: RoutineStripEntry[] = [...(routine.ticks ?? [])];
  for (const run of runs) {
    if (run.routineId !== routine.id || run.dryRun) continue;
    const outcome = run.status === "missed" && skipped(run.id) ? "skipped" : stripOutcome(run);
    if (outcome) entries.push({ at: run.finishedAt ?? run.scheduledFor, outcome, ...(rerun(run.id) ? { rerun: true as const } : {}) });
  }
  return entries.sort((a, b) => a.at - b.at).slice(-STRIP_RUNS);
}

/** `GET /api/routines`. */
export interface RoutinesAnswer extends MissingDevices {
  routines: Routine[];
  runs: AppRoutineRun[];
}
