import { z } from "zod";

import { localIso } from "./local-time.ts";
import { canManage, peerAllowed, resolveTeammate, type RosterMember } from "./peer-roster.ts";
import { redactSecretsInText } from "./redact.ts";
import { similarJob } from "./routine-bot-guard.ts";
import type { JsonValue } from "./schema.ts";
import type { RoutineAppEvent, RoutineStarts } from "../../packages/shared/routines.ts";
import type { Routine, RoutineRun } from "./routines.ts";
import type { WebhookTrigger } from "./webhooks.ts";

const WEEKDAY_NAMES = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"] as const;
const INSTRUCTIONS_SHOWN = 2_000;
const FIRES_SHOWN = 10;

const timestamp = (value: number | undefined | null) =>
  value !== undefined && value !== null && Number.isFinite(value) ? localIso(value) : null;

function agentRun(run: RoutineRun) {
  return {
    id: run.id,
    status: run.status,
    triggerSource: run.triggerSource ?? (run.manual ? "manual" : "schedule"),
    scheduledFor: timestamp(run.scheduledFor),
    startedAt: timestamp(run.startedAt),
    finishedAt: timestamp(run.finishedAt),
    attention: run.attention ? redactSecretsInText(run.attention).slice(0, 500) : null,
    output: run.output ? redactSecretsInText(run.output).slice(0, 1_000) : null,
    error: run.error ? redactSecretsInText(run.error).slice(0, 500) : null,
    executionThreadId: run.threadId ?? null,
  };
}

function instructionsOf(text: string, whole: boolean) {
  // Instructions may hold a credential and the result goes back to the model: scrub the whole value before previewing.
  const safe = redactSecretsInText(text);
  if (whole) return { instructions: safe };
  return { instructions: safe.slice(0, INSTRUCTIONS_SHOWN), instructionsTruncated: safe.length > INSTRUCTIONS_SHOWN };
}

function agentSchedule(schedule: Routine["schedule"]) {
  if (schedule.type === "once") return { type: "once" as const, at: new Date(schedule.at).toISOString() };
  if (schedule.type === "cron") return { ...schedule };
  if (schedule.type === "limit_reset") {
    return { type: "limit_reset" as const, engine: schedule.engine, repeat: schedule.repeat, at: schedule.at === null ? "not known yet; it runs once the engine reports its reset" : new Date(schedule.at).toISOString() };
  }
  if (schedule.type === "interval") {
    return {
      type: "interval" as const,
      everyMinutes: schedule.everyMinutes,
      anchorAt: new Date(schedule.anchorAt).toISOString(),
      ...(schedule.weekdays === undefined ? {} : { weekdays: schedule.weekdays.map((day) => WEEKDAY_NAMES[day]) }),
      ...(schedule.window === undefined ? {} : { window: { ...schedule.window } }),
      ...(schedule.endsAt === undefined ? {} : { endsAt: new Date(schedule.endsAt).toISOString() }),
    };
  }
  return { type: "weekly" as const, time: schedule.time, weekdays: schedule.weekdays.map((day) => WEEKDAY_NAMES[day]) };
}

const STARTS: Record<RoutineStarts, string> = {
  now: "right away: the app calls Tako's own address",
  minute: "within about a minute: Tako asks the app every minute",
  "minute-or-now": "within about a minute: your script reads the app. Right away once instant events is on (tako_action events.set-instant)",
  waits: "not yet: the app only calls an address, and instant events is off (tako_action events.set-instant)",
};

const agentEvent = ({ app, name, account, input, filter, says }: RoutineAppEvent, starts: RoutineStarts = "minute") =>
  ({ when: says, event: { app, name, ...(account ? { account } : {}), ...(input ? { input } : {}), ...(filter ? { filter } : {}) }, starts: STARTS[starts] });

export function agentRoutine(routine: Routine, latestRun?: RoutineRun, concern?: string | null, whole = false) {
  return {
    id: routine.id,
    kind: "schedule" as const,
    name: redactSecretsInText(routine.name),
    ...instructionsOf(routine.prompt, whole),
    continuity: routine.continuity === true,
    overlap: routine.overlap ?? "skip",
    runOnStartup: routine.runOnStartup === true,
    skippedRuns: routine.skippedRuns ?? 0,
    lastSkippedAt: timestamp(routine.lastSkippedAt),
    failureStreak: routine.failureStreak ?? 0,
    enabled: routine.enabled,
    runOn: routine.runOn,
    durationMinutes: routine.durationMinutes,
    ...(routine.timeoutMinutes === undefined ? {} : { timeoutMinutes: routine.timeoutMinutes }),
    ...(routine.catchUpMinutes === undefined ? {} : { catchUpMinutes: routine.catchUpMinutes }),
    ...(routine.probe?.event ? agentEvent(routine.probe.event, routine.starts) : { schedule: agentSchedule(routine.schedule), nextRunAt: timestamp(routine.nextRunAt) }),
    ...(routine.checkedAt ? { lastCheckedQuiet: timestamp(routine.checkedAt) } : {}),
    ...(routine.checkTrouble ? { checkProblem: redactSecretsInText(routine.checkTrouble) } : {}),
    ...(routine.strip?.length ? { lastOutcomes: routine.strip.map((entry) => `${localIso(entry.at)} ${entry.outcome}`) } : {}),
    ...(whole && routine.probe?.code ? { script: routine.probe.code } : {}),
    ...(routine.scriptRemoved ? { scriptRemoved: "Its script was removed. Save a new one only when the person asks." } : {}),
    ...(routine.chain ? { chain: routine.chain } : {}),
    ...(concern ? { concern } : {}),
    latestRun: latestRun ? agentRun(latestRun) : null,
  };
}

export function agentWebhook(webhook: WebhookTrigger, latestRun?: RoutineRun, whole = false) {
  return {
    id: webhook.id,
    kind: "webhook" as const,
    name: redactSecretsInText(webhook.name),
    ...instructionsOf(webhook.prompt, whole),
    when: "When another app sends something to its address. For the address to paste into that app's setup, call trigger_info with this trigger_id and include_address; the person also has Copy address on the Automations page.",
    enabled: webhook.enabled,
    runOn: webhook.runOn,
    eventTypes: webhook.eventTypes ?? [],
    calls: webhook.deliveryCount,
    lastCalledAt: timestamp(webhook.lastReceivedAt),
    latestRun: latestRun ? agentRun(latestRun) : null,
  };
}

export const FAILING_STREAK = 3;
const UNDER_WAY: ReadonlySet<string> = new Set(["queued", "running", "waiting"]);

export function concernAbout(routine: Routine, latestRun: RoutineRun | undefined, siblings: readonly Routine[]): string | null {
  const streak = routine.failureStreak ?? 0;
  if (streak >= FAILING_STREAK) {
    const cause = latestRun?.error ? ` (${redactSecretsInText(latestRun.error).slice(0, 160)})` : "";
    return `failed its last ${streak} runs${cause}`;
  }
  if (latestRun && UNDER_WAY.has(latestRun.status)) return null;
  if (routine.enabled && routine.nextRunAt === null && routine.schedule.type !== "limit_reset") return "nothing left to run";
  if (!routine.enabled || routine.schedule.type === "once") return null;
  const twin = siblings.find((other) => other.id !== routine.id && other.enabled && other.schedule.type !== "once" &&
    other.createdAt <= routine.createdAt && similarJob(other, routine));
  return twin ? `looks like the same job as "${redactSecretsInText(twin.name)}" (trigger_id ${twin.id})` : null;
}


function withAddress<T extends ReturnType<typeof agentRoutine>>(shown: T, linked: ReadonlyMap<string, string>, routineId: string): T {
  return [...linked.values()].includes(routineId) ? { ...shown, hasAddress: true } : shown;
}

type AgentTrigger = ReturnType<typeof agentRoutine> | ReturnType<typeof agentWebhook>;
export interface TriggerListing {
  now: string;
  timeZone: string;
  triggers?: AgentTrigger[];
  trigger?: AgentTrigger & { recentFires: Array<ReturnType<typeof agentRun>> };
  error?: string;
}

/** One bot's triggers of every kind, or one trigger with its recent fires. Runs are listed newest first. */
export function listTriggers(input: {
  botId: string;
  triggerId?: string;
  routines: readonly Routine[];
  webhooks: readonly WebhookTrigger[];
  runs: readonly RoutineRun[];
  timeZone: string;
  now: number;
}): TriggerListing {
  const routines = input.routines.filter((routine) => routine.botId === input.botId);
  const linked = new Map(input.webhooks.filter((webhook) => webhook.routineId && routines.some((routine) => routine.id === webhook.routineId)).map((webhook) => [webhook.id, webhook.routineId!]));
  // a routine's own address runs that routine: its fires are the routine's
  const ownerOf = (run: RoutineRun) => linked.get(run.routineId) ?? run.routineId;
  const latest = new Map<string, RoutineRun>();
  for (const run of input.runs) {
    if (run.botId === input.botId && !latest.has(ownerOf(run))) latest.set(ownerOf(run), run);
  }
  const webhooks = input.webhooks.filter((webhook) => webhook.botId === input.botId && !linked.has(webhook.id));
  const header = { now: localIso(input.now), timeZone: input.timeZone };
  if (input.triggerId) {
    const routine = routines.find((candidate) => candidate.id === input.triggerId);
    const webhook = webhooks.find((candidate) => candidate.id === input.triggerId);
    if (!routine && !webhook) return { ...header, error: "No trigger with that id belongs to this bot. Call trigger_info without trigger_id to see its ids." };
    const fires = input.runs.filter((run) => ownerOf(run) === input.triggerId).slice(0, FIRES_SHOWN).map(agentRun);
    const shown = routine ? withAddress(agentRoutine(routine, latest.get(routine.id), concernAbout(routine, latest.get(routine.id), routines), true), linked, routine.id) : agentWebhook(webhook!, latest.get(webhook!.id), true);
    return { ...header, trigger: { ...shown, recentFires: fires } };
  }
  return {
    ...header,
    triggers: [
      ...routines.map((routine) => withAddress(agentRoutine(routine, latest.get(routine.id), concernAbout(routine, latest.get(routine.id), routines)), linked, routine.id)),
      ...webhooks.map((webhook) => agentWebhook(webhook, latest.get(webhook.id))),
    ].slice(0, 100),
  };
}

const source = { fromBotId: z.string().min(1).max(128), fromThreadId: z.string().min(1).max(128), forBotId: z.unknown().optional() };
const triggerRequestSchema = z.union([
  z.object({ ...source, action: z.literal("create"), kind: z.literal("schedule"), routine: z.unknown(), suggest: z.literal(true).optional() }).strict(),
  z.object({ ...source, action: z.literal("create"), kind: z.literal("webhook"), webhook: z.unknown() }).strict(),
  z.object({ ...source, action: z.literal("update"), triggerId: z.string().min(1).max(200), changes: z.record(z.string(), z.unknown()) }).strict(),
  z.object({ ...source, action: z.enum(["pause", "resume", "delete"]), triggerId: z.string().min(1).max(200) }).strict(),
  z.object({ ...source, action: z.literal("run_now"), triggerId: z.string().min(1).max(200), test: z.literal(true).optional(), payload: z.unknown().optional() }).strict(),
]);
const TEST_PAYLOAD_MAX = 32 * 1024;
const SAMPLE_NEEDED = "Nothing ran: a webhook's run_now runs its real steps on a sample, never a dry run. Call trigger action=run_now again with this trigger_id and payload, a realistic sample shaped as that app posts it (its usual field names), with the person's own name and email, and no test, so the row lands and the email reaches them.";

const WEBHOOK_FIELDS = new Set(["name", "instructions", "runOn", "eventTypes"]);

export type ParsedTriggerRequest =
  | { ok: false; error: string }
  | { ok: true; kind: "schedule"; forBotId: unknown; suggested?: true; proposal: { action: string; routine?: unknown; routineId?: string; changes?: unknown; test?: boolean } }
  | { ok: true; kind: "webhook"; forBotId: unknown; operation: { action: string; webhook?: unknown; webhookId?: string; changes?: unknown }; payload?: JsonValue };

const WEEKDAY = "monday|tuesday|wednesday|thursday|friday|saturday|sunday";
// a day said relative to when the automation was made: true that day, wrong every day after
const RELATIVE_DAY = new RegExp(`\\s*[,(-]?\\s*\\b(?:(?:due|on|for|by|until)\\s+)?(?:today|tonight|tomorrow(?:\\s+(?:morning|afternoon|evening|night))?|yesterday|this\\s+(?:morning|afternoon|evening|week|weekend|month)|next\\s+(?:week|month|weekend|${WEEKDAY})|in\\s+\\d+\\s+(?:days?|weeks?))\\b\\s*\\)?`, "gi");

/** An automation's name without a day said relative to now ("Calculus midterm tomorrow" names it "Calculus midterm"),
 * so it stays true after that day; a name that is nothing but such a day stays as it was. */
export function timelessName(name: string): string {
  const kept = name.replace(RELATIVE_DAY, " ").replace(/\s{2,}/g, " ").replace(/^[\s,:;-]+|[\s,:;-]+$/g, "");
  return kept.length >= 2 ? kept : name;
}

function withTimelessName<T>(value: T): T {
  if (!value || typeof value !== "object" || Array.isArray(value)) return value;
  const record = value as Record<string, unknown>;
  return typeof record.name === "string" ? { ...record, name: timelessName(record.name) } as T : value;
}

export function parseTriggerRequest(body: unknown, kindOf: (id: string) => "schedule" | "webhook"): ParsedTriggerRequest {
  const parsed = triggerRequestSchema.safeParse(body);
  if (!parsed.success) return { ok: false, error: "invalid trigger request" };
  const request = parsed.data;
  if (request.action === "create") Object.assign(request, request.kind === "schedule" ? { routine: withTimelessName(request.routine) } : { webhook: withTimelessName(request.webhook) });
  if (request.action === "update") request.changes = withTimelessName(request.changes);
  if (request.action === "create") {
    return request.kind === "schedule"
      ? { ok: true, kind: "schedule", forBotId: request.forBotId, ...(request.suggest ? { suggested: true } : {}), proposal: { action: "create", routine: request.routine } }
      : { ok: true, kind: "webhook", forBotId: request.forBotId, operation: { action: "create", webhook: request.webhook } };
  }
  const changes = request.action === "update" ? request.changes : undefined;
  const kind = kindOf(request.triggerId);
  const payload = request.action === "run_now" ? request.payload : undefined;
  if (payload !== undefined && kind === "schedule") return { ok: false, error: "payload is for run_now on a webhook: a sample of what the sending app posts. A schedule runs without one." };
  if (request.action === "run_now" && kind !== "schedule" && (payload === undefined || request.test)) return { ok: false, error: SAMPLE_NEEDED };
  if (payload !== undefined) {
    if (payload === null || typeof payload !== "object" || Array.isArray(payload)) return { ok: false, error: "payload must be a JSON object: the body the sending app posts." };
    if (JSON.stringify(payload).length > TEST_PAYLOAD_MAX) return { ok: false, error: "payload is too long: send a sample of at most 32 KB." };
  }
  if (kind === "schedule") {
    if (changes && "eventTypes" in changes) return { ok: false, error: "webhook_event_types applies only to webhook triggers" };
    const test = request.action === "run_now" && request.test ? { test: true } : {};
    return { ok: true, kind: "schedule", forBotId: request.forBotId, proposal: { action: request.action, routineId: request.triggerId, ...(changes ? { changes } : {}), ...test } };
  }
  const misplaced = changes && Object.keys(changes).find((key) => !WEBHOOK_FIELDS.has(key));
  if (misplaced) return { ok: false, error: `A webhook trigger has no ${misplaced}; it fires when its link is called. Change name, instructions, run_on or webhook_event_types.` };
  return { ok: true, kind: "webhook", forBotId: request.forBotId, operation: { action: request.action, webhookId: request.triggerId, ...(changes ? { changes } : {}) }, ...(payload !== undefined ? { payload: payload as JsonValue } : {}) };
}

/** An automation is part of a bot's setup: another bot named by for_bot_id needs the sender's authority, not just reach. */
/** `owner`: a turn the owner drove reaches any of their bots with the same audience; `managed`: what the bot manages;
 * `none`: a turn from outside, where nothing confines what it starts, reaches no other bot's automations. */
export type TriggerReach = "owner" | "managed" | "none";

export function setsUpAutomations(from: RosterMember, target: RosterMember, reach: TriggerReach): boolean {
  if (target.id === from.id) return true;
  if (reach === "none") return false;
  return reach === "owner" ? !target.hidden && peerAllowed({ visibility: from.visibility }, target) : canManage(from, target);
}

export interface AutomationsElsewhere {
  forBot: { botId: string; name: string };
  read(triggerId: string | undefined, includeAddress: boolean): Promise<TriggerListing>;
  change(request: Record<string, unknown>, fromThreadId: string): Promise<{ status: number; body: Record<string, unknown> }>;
}

export type TriggerTarget = { forBot?: { botId: string; name: string } } | { status: number; error: string } | AutomationsElsewhere;

export function triggerTarget<T extends RosterMember>(from: T, forBotId: unknown, bot: (id: string) => T | null | undefined, bots?: readonly T[], reach: TriggerReach = "managed"):
  { forBot?: { botId: string; name: string } } | { status: number; error: string } {
  if (forBotId === undefined) return {};
  const id = typeof forBotId === "string" ? forBotId.trim().slice(0, 128) : "";
  if (!id) return { status: 400, error: 'for_bot_id must be a bot id from list_bots, e.g. { "for_bot_id": "bot-abc123" }' };
  if (id === from.id) return {};
  // a model often writes the name it just saw ("Scout"); a unique reachable name means that bot, as in coordinate_bots
  const named = bot(id) ? undefined : bots && resolveTeammate(bots, from, id);
  const target = bot(named && "id" in named ? named.id : id);
  if (target?.id === from.id) return {};
  if (!target) return { status: 404, error: "no bot with that id: call list_bots and copy the exact id from the result" };
  if (reach === "none") return { status: 403, error: "Only a turn the person started sets up another bot's automations. Tell them what you would set up." };
  if (!setsUpAutomations(from, target, reach)) return { status: 403, error: "that bot's automations are set up by its Chief, or it is unavailable. You can still hand it the work itself with coordinate_bots, or tell the person what to set up there." };
  return { forBot: { botId: target.id, name: target.name } };
}
