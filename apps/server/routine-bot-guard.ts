import type { RoutineRequestDefinition } from "../../packages/shared/routine-request.ts";
import type { RoutineProbe } from "../../packages/shared/routines.ts";

export const WATCH_MAX_DAYS = 30;
const DAY_MS = 24 * 60 * 60_000;

const URGENT = new RegExp([
  String.raw`\burgent`, String.raw`\bimmediately\b`, String.raw`\basap\b`, String.raw`\bas soon as\b`, String.raw`\bright away\b`,
  String.raw`\bany ?time\b`, String.raw`\b24 ?/ ?7\b`, String.raw`\b(?:all|round|around) the clock\b`, String.raw`\b(?:over ?night|all night|at night|nightly|midnight)\b`,
  String.raw`\b(?:is |goes |went |site |server |service |website )?(?:down|offline|outage|unreachable)\b`, String.raw`\buptime\b`, String.raw`\bincident`,
  String.raw`\bsecurity\b`, String.raw`\bbreach`, String.raw`\bintrusion`, String.raw`\bfraud`, String.raw`\bsuspicious\b`,
  String.raw`\btrad(?:e|es|ing)\b`, String.raw`\bstop.?loss\b`, String.raw`\b(?:drops?|falls?|rises?|goes|gets|hits?) (?:below|under|above|over|to)\b`,
  String.raw`\b(?:below|under|above|over) [$€£₹¥]?\d`, String.raw`\bthreshold`,
].join("|"), "i");
const WHEN = /\b(?:tell|let|notify|ping|alert|message|text|email|remind|inform)\b[^.\n]{0,40}\b(?:when|once|as soon as|the moment|if)\b/i;
const HAPPENS_ONCE = new RegExp([
  String.raw`\bships?\b`, String.raw`\bshipped\b`, String.raw`\blaunch(?:es|ed)?\b`, String.raw`\breleased?\b`, String.raw`\bcomes? out\b`,
  String.raw`\b(?:is|are|it's|gets?|goes|go) (?:out|live|released|published|announced|available|approved|merged|accepted|done|ready|back|open|delivered|shipped)\b`,
  String.raw`\b(?:back )?in stock\b`, String.raw`\barrives?\b`, String.raw`\b(?:re)?opens?\b`, String.raw`\b(?:replies|responds|answers|writes back|gets back)\b`,
  String.raw`\bfinish(?:es|ed)?\b`, String.raw`\bappears?\b`, String.raw`\bbecomes? available\b`, String.raw`\bresults? (?:are|is) (?:out|up|posted)\b`,
].join("|"), "i");
const ONGOING = /\b(?:every ?time|each time|whenever|any ?time|every new|each new|all new|any new|keep (?:watching|checking|an eye|me (?:posted|updated))|ongoing|always|until i say|until (?:i|you) stop|(?:when|once|if) (?:an?|any|some(?:one|body)?|any(?:one|body)))\b/i;

/** Instructions that watch for something that happens once ("tell me when the new iPad ships"), not one that repeats. */
export function looksOneOff(text: string): boolean {
  return WHEN.test(text) && HAPPENS_ONCE.test(text) && !ONGOING.test(text) && !URGENT.test(text);
}

export function guardBotDefinition(definition: RoutineRequestDefinition, now: number): RoutineRequestDefinition {
  const { schedule } = definition;
  if (schedule.type !== "interval" || !looksOneOff(`${definition.name}\n${definition.instructions}`)) return definition;
  return { ...definition, schedule: { ...schedule, endsAt: Math.min(schedule.endsAt ?? Infinity, now + WATCH_MAX_DAYS * DAY_MS) } };
}

const whenOf = (schedule: { type: string; time?: string; weekdays?: readonly number[]; expression?: string }) =>
  JSON.stringify([schedule.type, schedule.time, schedule.weekdays, schedule.expression]);

/** A bot's new routine with the defaults, except where the bot already has one with these instructions at the time it
 * asked for: then it stays as asked, so the same request is still found to be a repeat. */
export function guardAgainst(definition: RoutineRequestDefinition, existing: ReadonlyArray<{ prompt: string; schedule: { type: string } }>, now: number): RoutineRequestDefinition {
  const asked = whenOf(definition.schedule);
  const twin = existing.some((routine) => routine.prompt.trim() === definition.instructions.trim() && whenOf(routine.schedule) === asked);
  return twin ? definition : guardBotDefinition(definition, now);
}

const sameProbe = (a: RoutineProbe | undefined, b: RoutineProbe | undefined) =>
  Boolean(a && b && a.kind === b.kind && a.url === b.url && (a.selector ?? "") === (b.selector ?? "") && (a.command ?? "") === (b.command ?? "") && a.code === b.code);

export interface ExistingRoutine { id: string; name: string; prompt: string; botId: string; enabled: boolean; probe?: RoutineProbe }

/** The bot's routine, on or paused, that already checks the same page, price, feed or script. Identical instructions and
 * settings are refused where a card is checked (routine-requests.ts). */
export function duplicateOf<T extends ExistingRoutine>(routines: readonly T[], botId: string, definition: Pick<RoutineRequestDefinition, "probe">): T | null {
  return routines.find((routine) => routine.botId === botId && sameProbe(routine.probe, definition.probe)) ?? null;
}

/** What the bot reads when it tried to make a second routine for the same thing. */
export function duplicateRefusal(existing: ExistingRoutine): string {
  const state = existing.enabled ? "it is on" : "it is paused; resume it with that trigger_id";
  return `This bot already has a routine for that: "${existing.name}" (trigger_id ${existing.id}; ${state}). ` +
    "Change that one with action update instead of making another, and tell the person it is already set up.";
}

const significant = (text: string) => new Set(text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((word) => word.length > 3));

/** A run of a scheduled routine asking to create a routine that mostly repeats its own instructions: the run read its
 * "every morning" as a request (Hermes Agent's cron RECURSION rule). The refusal it reads, or null. */
export function selfSpawnRefusal(run: { routineName: string; triggerSource?: string } | null, runPrompt: string | undefined, definition: { instructions?: unknown } | undefined): string | null {
  if (!run || run.triggerSource === "webhook" || !runPrompt || typeof definition?.instructions !== "string") return null;
  const own = significant(runPrompt), asked = significant(definition.instructions);
  if (!asked.size || !own.size) return null;
  const shared = [...asked].filter((word) => own.has(word)).length;
  if (shared / Math.min(asked.size, own.size) < 0.6) return null;
  return `This is a run of the automation "${run.routineName}", which already repeats on its own schedule. Nothing was set up: do its work now and report the result.`;
}

export interface WatchFacts { prompt: string; name: string; createdAt: number; sourceThreadId?: string; schedule: { type: string } }

/** A watch a bot made from a chat for something that happens once: it ends once it has told the person. */
export function endsOnReport(routine: WatchFacts): boolean {
  return Boolean(routine.sourceThreadId) && routine.schedule.type !== "once" && routine.schedule.type !== "limit_reset" &&
    looksOneOff(`${routine.name}\n${routine.prompt}`);
}

/** Such a watch that has been looking for 30 days without the thing happening. */
export function watchExpired(routine: WatchFacts, now: number): boolean {
  return endsOnReport(routine) && now - routine.createdAt >= WATCH_MAX_DAYS * DAY_MS;
}

/** Two automations' names and instructions that read as one job: the same name apart from a place in a series, or
 * at least half their words in common. */
export function similarJob(a: { name: string; prompt: string }, b: { name: string; prompt: string }): boolean {
  const stem = nameStem(a.name);
  if (stem !== "" && stem === nameStem(b.name)) return true;
  const left = significant(`${a.name} ${a.prompt}`), right = significant(`${b.name} ${b.prompt}`);
  const shared = [...left].filter((word) => right.has(word)).length;
  return shared / (left.size + right.size - shared || 1) >= 0.5;
}

const SEQUENCE_WORDS = new Set(["run", "runs", "part", "batch", "round", "step", "wave", "pass", "phase", "no", "of", "first", "second", "third", "fourth", "fifth", "next", "last", "final", "one", "two", "three", "four", "five"]);
const tokens = (text: string) => text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((word) => word && !/^\d+(?:st|nd|rd|th)?$/.test(word));
/** A name without its place in a series: "Cooked video tweet, trickle run 2" and "... run 3" share one. */
const nameStem = (name: string) => tokens(name).filter((word) => !SEQUENCE_WORDS.has(word)).sort().join(" ");
function sameSteps(a: string, b: string): boolean {
  const left = new Set(tokens(a)), right = new Set(tokens(b));
  const shared = [...left].filter((word) => right.has(word)).length;
  return shared / (left.size + right.size - shared || 1) >= 0.9;
}

export interface OnceSibling { id: string; name: string; prompt: string; botId: string; enabled: boolean; schedule: { type: string; at?: number | null }; nextRunAt: number | null; sourceThreadId?: string }

/** How many one-time routines one bot may have due within `PENDING_ONCE_DAYS`; past that a job is one repeating routine. */
export const MAX_PENDING_ONCE = 5;
/** Reminders further out than this (a renewal in six months) never hold one of those places. */
export const PENDING_ONCE_DAYS = 7;
const waitingOnce = (routine: OnceSibling, botId: string, now: number) =>
  routine.botId === botId && routine.schedule.type === "once" && (routine.schedule.at ?? 0) > now;
const dueSoon = (routine: OnceSibling, now: number) => (routine.schedule.at ?? 0) <= now + PENDING_ONCE_DAYS * DAY_MS;

/** A one-time routine of this bot still to run that a new one-time routine would split one job with: one named the same
 * apart from its place in a series ("trickle run 2"), or with the same steps. */
export function onceSiblingOf<T extends OnceSibling>(routines: readonly T[], botId: string, _threadId: string, definition: Pick<RoutineRequestDefinition, "name" | "instructions" | "schedule">, now: number): T | null {
  if (definition.schedule.type !== "once") return null;
  const stem = nameStem(definition.name);
  return routines.find((routine) => waitingOnce(routine, botId, now) && routine.enabled && routine.nextRunAt !== null &&
    ((stem !== "" && nameStem(routine.name) === stem) || sameSteps(routine.prompt, definition.instructions))) ?? null;
}

const ONE_ROUTINE = 'For more runs, change that one with action=update to schedule {"type":"interval","every_minutes":…,"starts_at":…,"ends_at":…} ' +
  "(window_start and window_end if useful) or a cron, and say in its instructions what each run does and how it knows how far the job is; " +
  "to move it, update its time; or let its run set itself to run once more with action=again. Tell the person it is one automation.";

/** What the bot reads when it tried to split one job into several one-time routines. */
export function onceSiblingRefusal(existing: Pick<OnceSibling, "id" | "name">): string {
  return `Nothing new was set up: "${existing.name}" (trigger_id ${existing.id}) is already waiting to run for this, and one job is one automation. ${ONE_ROUTINE}`;
}

/** What the bot reads when it already has as many one-time routines due within PENDING_ONCE_DAYS as it may. */
export function onceCapRefusal(waiting: ReadonlyArray<Pick<OnceSibling, "id" | "name">>): string {
  const names = waiting.map((routine) => `"${routine.name}" (trigger_id ${routine.id})`).join(", ");
  return `Nothing new was set up: this bot already has ${waiting.length} one-time routines waiting to run in the next ${PENDING_ONCE_DAYS} days (${names}), the most it may have. ` +
    `Fold this into one of them, or replace them with one repeating routine. ${ONE_ROUTINE}`;
}

/** Why a bot's new routine from `threadId` is one it already has, or null: the same check of the same thing, one more
 * one-time run of a job it already set up, or a one-time routine due within PENDING_ONCE_DAYS past the most it may have waiting. */
export function repeatRefusal(routines: readonly (ExistingRoutine & OnceSibling)[], botId: string, threadId: string, definition: RoutineRequestDefinition, now: number): string | null {
  const twin = duplicateOf(routines, botId, definition);
  if (twin) return duplicateRefusal(twin);
  const sibling = onceSiblingOf(routines, botId, threadId, definition, now);
  if (sibling) return onceSiblingRefusal(sibling);
  if (definition.schedule.type !== "once" || (definition.schedule.at ?? 0) > now + PENDING_ONCE_DAYS * DAY_MS) return null;
  const waiting = routines.filter((routine) => waitingOnce(routine, botId, now) && dueSoon(routine, now));
  return waiting.length >= MAX_PENDING_ONCE ? onceCapRefusal(waiting) : null;
}
