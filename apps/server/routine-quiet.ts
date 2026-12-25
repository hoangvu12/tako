// Quiet, honest routines: what a probe check may read, when a routine may move ("around this time"), and the strip of
// its last seven outcomes, which tells "didn't fire" from "fired, nothing new". Pure over a routine and its runs.
import { ROUTINE_AROUND_MS, runStrip, STRIP_RUNS, type RoutineAppEvent, type RoutineCheck, type RoutineCheckTick, type RoutineProbe, type RoutineStripEntry, type RoutineTiming } from "../../packages/shared/routines.ts";
export { SELF_CAP_STOP } from "../../packages/shared/routines.ts";
import type { Routine, RoutineCheckResult, RoutineRun } from "./routines.ts";
import { intervalHasRestrictions } from "./routine-intervals.ts";
import type { RoutineSchedule } from "./routine-schedules.ts";

const MAX_URL = 2_000;

let freeRerun: (runId: string) => boolean = () => false;
let limitSkip: (runId: string) => boolean = () => false;
/** The runs re-run free after an update was rolled back, and those the weekly limit skipped
 * (apps/server/host/routine-quiet-host.ts): each marked on the strip. */
export function useFreeReruns(isFree: (runId: string) => boolean, isSkipped: (runId: string) => boolean = () => false): void { freeRerun = isFree; limitSkip = isSkipped; }

const MAX_COMMAND = 2_000;
export const MAX_CODE = 10_000;
const SELECTOR = /^[a-z][a-z0-9-]*$|^[a-z][a-z0-9-]*[#.][\w-]+$|^[#.][\w-]+$/i;

const MAX_EVENT_INPUT = 10_000;
const APP_NAME = /^[\w.-]{1,120}$/;
const wordsWithin = (value: unknown, most: number): string => {
  const words = typeof value === "string" ? value.trim() : "";
  return words.length <= most ? words : "";
};

function cleanEvent(value: unknown): RoutineAppEvent {
  const { app, name, account, input, filter, says, shown } = (value ?? {}) as Partial<RoutineAppEvent>;
  if (!APP_NAME.test(String(app)) || !APP_NAME.test(String(name))) throw new Error("Give the event its app and name, as find_app_actions shows them");
  const line = wordsWithin(says, 160);
  if (!line) throw new Error('Give the event says: a few words such as "When a pull request opens"');
  if (input !== undefined && (!input || typeof input !== "object" || Array.isArray(input) || JSON.stringify(input).length > MAX_EVENT_INPUT)) throw new Error("The event's input is an object with its settings");
  const rows = Array.isArray(shown) ? shown.flatMap((row) => typeof row?.label === "string" && typeof row.value === "string" ? [{ label: row.label.slice(0, 80), value: row.value.slice(0, 200), ...(typeof row.field === "string" ? { field: row.field.slice(0, 120) } : {}) }] : []) : [];
  return { app: app!, name: name!, says: line, ...(wordsWithin(account, 200) ? { account: wordsWithin(account, 200) } : {}), ...(input && Object.keys(input).length ? { input } : {}),
    ...(wordsWithin(filter, 200) ? { filter: wordsWithin(filter, 200) } : {}), ...(rows.length ? { shown: rows } : {}) };
}

/** A probe as asked for: undefined for none, an error for one that cannot be read. */
export function cleanProbe(value: unknown): RoutineProbe | undefined {
  if (value == null) return undefined;
  const { kind, url, selector, command, post, access, saveTo, saveMode, code, event } = value as Partial<RoutineProbe>;
  if (kind !== "script" && (post !== undefined || access !== undefined || saveTo !== undefined || saveMode !== undefined)) throw new Error("A page, feed or price check cannot post what it reads, save it to a file or run with full access; only a script check can");
  if (kind === "apps" || kind === "event") {
    const script = typeof code === "string" ? code.trim() : "";
    if ((!script && kind === "apps") || script.length > MAX_CODE) throw new Error(`Give the apps check its code, at most ${MAX_CODE} characters`);
    return { kind, url: "", ...(kind === "event" ? { event: cleanEvent(event) } : {}), ...(script ? { code: script } : {}) };
  }
  if (kind === "script") {
    const line = typeof command === "string" ? command.trim() : "";
    if (!line || line.length > MAX_COMMAND || /[\0\r\n]/.test(line)) throw new Error("Give the script check one command line of at most 2,000 characters");
    if (post !== undefined && post !== true) throw new Error("A script check's post can only be true");
    if (access !== undefined && access !== "full") throw new Error("A script check's access can only be full");
    const file = saveTo === undefined ? undefined : workspaceRelative(saveTo);
    if (saveMode !== undefined && (saveMode !== "append" || !file)) throw new Error("save_mode can only be append, and only with save_to");
    return { kind, url: "", command: line, ...(post ? { post } : {}), ...(access ? { access } : {}), ...(file ? { saveTo: file } : {}), ...(saveMode ? { saveMode } : {}) };
  }
  if (kind !== "page" && kind !== "feed" && kind !== "price") throw new Error("Choose a page, a feed, a price or a script to check");
  const text = typeof url === "string" ? url.trim() : "";
  let parsed: URL;
  try { parsed = new URL(text); } catch { throw new Error("Give the page's full web address, starting with https://"); }
  if ((parsed.protocol !== "http:" && parsed.protocol !== "https:") || parsed.username || parsed.password || text.length > MAX_URL) {
    throw new Error("Only an http or https address with no sign-in details can be checked");
  }
  const part = typeof selector === "string" ? selector.trim() : "";
  if (part && (kind !== "page" || !SELECTOR.test(part) || part.length > 200)) throw new Error("A selector applies only to a page check, as #id, .class, tag, tag#id or tag.class");
  return { kind, url: parsed.toString(), ...(part ? { selector: part } : {}) };
}

// Security: a script's output is outside text, so it never lands where the bot reads its own memory, personality or skills.
const BOT_OWN = new Set(["memory.md", "memory", "soul.md", "skills"]);

/** A path inside the bot's own folder, as given: relative, no `..`, no hidden first part, a plain file name at the end. */
export function workspaceRelative(value: unknown): string {
  const path = typeof value === "string" ? value.trim().replace(/^\.\/+/, "") : "";
  const parts = path.split("/");
  if (!path || path.length > 300 || path.startsWith("/") || /[\0\\:]/.test(path) || parts.some((part) => !part || part === "." || part === "..") || parts[0]!.startsWith(".") || BOT_OWN.has(parts[0]!.toLowerCase())) {
    throw new Error("save_to is a file path inside the bot's own folder, such as reports/prices.md");
  }
  return path;
}

/** A probe as kept on disk; anything out of range is dropped. */
export function loadProbe(value: unknown): RoutineProbe | undefined {
  try { return cleanProbe(value); } catch { return undefined; }
}

/** Only a run at a time of day may move: a daily, weekly, one-off or cron run. */
export const mayMove = (schedule: RoutineSchedule): boolean => schedule.type === "daily" || schedule.type === "cron" || schedule.type === "once";

export function cleanTiming(value: unknown, schedule: RoutineSchedule, checks: readonly RoutineCheck[] | undefined): RoutineTiming | undefined {
  if (value == null) return undefined;
  if (value !== "around") throw new Error("Choose an exact time or around this time");
  return mayMove(schedule) && !checks?.length ? "around" : undefined;
}

/** How far this routine's run may move either way; 0 for its exact time. */
export const flexOf = (routine: Pick<Routine, "timing" | "schedule" | "checks">): number =>
  routine.timing === "around" && mayMove(routine.schedule) && !routine.checks?.length ? ROUTINE_AROUND_MS : 0;

/** The probe and timing a patch leaves: its own, or the routine's when it names none. */
export function quietPatch(patch: { probe?: RoutineProbe | null; timing?: RoutineTiming | null; prompt?: string }, routine: Pick<Routine, "probe" | "timing" | "prompt">) {
  return {
    probe: Object.hasOwn(patch, "probe") ? patch.probe : checkFitsInstructions(routine.probe, routine.prompt, patch.prompt ?? routine.prompt) ? routine.probe : null,
    timing: Object.hasOwn(patch, "timing") ? patch.timing : routine.timing,
  };
}

export const checkFitsInstructions = (probe: RoutineProbe | undefined, before: string, after: string): boolean => probe?.kind !== "apps" || before.trim() === after.trim();

/** Drops the quiet fields an update cleared, and the probe's ticks once it has no checks. */
export function dropQuietFields(routine: Routine, clean: Pick<Routine, "probe" | "timing" | "checks">, removed: RoutineProbe | undefined): void {
  if (removed?.kind === "apps") routine.scriptRemoved = true;
  if (clean.probe) delete routine.scriptRemoved;
  if (!clean.probe) delete routine.probe;
  if (!clean.timing) delete routine.timing;
  if (!clean.checks) delete routine.ticks;
}

/** A check that started no run leaves a tick: "quiet" when it read everything and found nothing, "failed" when it could
 * not read. One that started a run leaves none: that run is the strip's entry. */
function nextTicks(routine: Pick<Routine, "ticks">, result: { run?: unknown; trouble?: string; held?: true }, at: number): RoutineCheckTick[] | undefined {
  if (result.run || result.held) return routine.ticks;
  return [...(routine.ticks ?? []), { at, outcome: result.trouble ? "failed" as const : "quiet" as const }].slice(-STRIP_RUNS);
}

const troubleOf = (result: RoutineCheckResult): string | undefined => result.trouble?.slice(0, 300);

export function recordCheck(routine: Routine, result: RoutineCheckResult, at: number, manual: boolean): void {
  delete routine.wakeAt;
  delete routine.checkTrouble;
  const trouble = troubleOf(result);
  if (result.wakeAt !== undefined) routine.wakeAt = result.wakeAt;
  if (trouble) routine.checkTrouble = trouble;
  if (!trouble && !result.run) routine.checkedAt = at;
  if (!manual) routine.ticks = nextTicks(routine, result, at);
}

export const dueMovesOnlyTimes = ({ probe, schedule }: Pick<Routine, "probe" | "schedule">): boolean =>
  probe?.kind === "event" && schedule.type === "interval" && !intervalHasRestrictions(schedule);

export function recordTimesOnlyInMemory(routine: Routine, result: RoutineCheckResult, at: number): boolean {
  if (routine.probe?.kind !== "event" || !result.held || result.run || troubleOf(result) !== routine.checkTrouble) return false;
  recordCheck(routine, result, at, false);
  return true;
}

export function loadTicks(value: unknown): RoutineCheckTick[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const ticks = value.filter((tick): tick is RoutineCheckTick => Boolean(tick) && Number.isSafeInteger(tick.at) && tick.at >= 0 &&
    (tick.outcome === "quiet" || tick.outcome === "failed")).map(({ at, outcome }) => ({ at, outcome })).slice(-STRIP_RUNS);
  return ticks.length ? ticks : undefined;
}

/** The last seven outcomes, oldest first: finished runs (not tests) and the checks' ticks. */
export function stripOf(runs: readonly RoutineRun[], routine: Pick<Routine, "id" | "ticks">): RoutineStripEntry[] {
  return runStrip(runs, routine, freeRerun, limitSkip);
}
