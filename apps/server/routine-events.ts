import { createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";

import type { AppEventWay } from "../../packages/shared/connected-apps.ts";
import type { RoutineAppEvent, RoutineStarts } from "../../packages/shared/routines.ts";
import { AppReadError, type AppDoor, type EventRead } from "./app-door/door.ts";
import type { AppEventRun } from "./app-actions/contract.ts";
import type { EventMemory, EventReply } from "./app-actions/runner-protocol.ts";
import { eventBlock, eventPrompt, mergeEventBlock } from "./app-events.ts";
import { writeFileAtomic } from "./atomic.ts";
import { DeviceLinkError } from "./device-link/route.ts";
import type { InstantEventsHost } from "./instant-events/instant-events.ts";
import type { SentRequest } from "./instant-events/receiver.ts";
import { appsProbe } from "./routine-app-script.ts";
import { dealtWith } from "./routine-outcomes.ts";
import type { Routine, RoutineCheckResult, RoutineChecks, RoutineRun } from "./routines.ts";

const KEY_PREFIX = "evt-";
const EVERY_MS = 60_000;
const CHECKS_AT_ONCE = 2;
const ARRIVALS_AT_ONCE = 4;
const RENEW_MS = 12 * 60 * 60_000;
const TIME_LIMIT_MS = 60_000;
const QUEUE_MAX = 500;
const PENDING_MS = 3 * 60 * 60_000;
const STUCK_AFTER = 3;
const RETRY_FIRST_MS = 5 * 60_000;
const RETRY_MAX_MS = 4 * 60 * 60_000;

interface Kept {
  from: string;
  account: string;
  memory: EventMemory;
  queue: { at: number; item: unknown }[];
  pending?: { key: string; at: number; count: number };
  fails?: number;
  retryAt?: number;
  trouble?: string;
  signedUp?: SignedUp;
}

interface SignedUp { token: string; address: string; botId: string; event: RoutineAppEvent; renewedAt: number; homeBackAt?: number; scriptBehind?: boolean; lookKey?: string }

export interface RoutineEventsDeps {
  dataDir: string;
  now?: () => number;
  runEvent: AppDoor["runEvent"];
  wayOf(app: string, event: string): AppEventWay | undefined;
  appName(app: string): string;
  stuck?(routine: Routine, app: string, reason: string, count: number): void;
  instant(): Pick<InstantEventsHost, "view" | "known" | "path"> | undefined;
  routine(id: string): Routine | undefined;
  wake(routineId: string): void;
  scriptStartsOver(routineId: string): void;
}

export type EventBaseline = Pick<EventRead, "account" | "memory">;

const sourceOf = ({ app, name, account, input }: RoutineAppEvent): string => createHash("sha256").update(JSON.stringify([app, name, account, input])).digest("hex").slice(0, 32);

function* wordsIn(value: unknown): Generator<string> {
  if (value && typeof value === "object") for (const inner of Object.values(value)) yield* wordsIn(inner);
  else if (value !== null && value !== undefined) yield String(value);
}

const passes = (item: unknown, filter: string | undefined): boolean => !filter || [...wordsIn(item)].join("\n").toLowerCase().includes(filter.toLowerCase());

const idOf = (item: unknown): string => {
  const id = item && typeof item === "object" ? (item as { id?: unknown }).id : undefined;
  return typeof id === "string" || typeof id === "number" ? String(id) : createHash("sha256").update(JSON.stringify(item) ?? "").digest("hex").slice(0, 12);
};

function inLanes(count: number) {
  const lanes: Promise<unknown>[] = Array.from({ length: count }, () => Promise.resolve());
  let asked = 0;
  return <T>(work: () => Promise<T>): Promise<T> => {
    const lane = asked++ % count, done = lanes[lane]!.then(work);
    lanes[lane] = done.catch(() => {});
    return done;
  };
}

function bodyOf(body: string, type = ""): unknown {
  if (type.includes("x-www-form-urlencoded")) return Object.fromEntries(new URLSearchParams(body));
  try { return JSON.parse(body) as unknown; } catch { return body || {}; }
}

const hasEnded = ({ status }: RoutineRun): boolean => ["completed", "failed", "cancelled", "missed"].includes(status);

export function createRoutineEvents(deps: RoutineEventsDeps) {
  const now = deps.now ?? Date.now;
  const folder = join(deps.dataDir, "routine-events");
  const fileOf = (routineId: string) => join(folder, `${routineId}.json`);
  const known = new Map<string, Kept>();
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  for (const name of readdirSync(folder).filter((one) => one.endsWith(".json"))) try { known.set(name.slice(0, -5), JSON.parse(readFileSync(join(folder, name), "utf8")) as Kept); } catch { }
  const instantEvents = () => deps.instant()!;
  const checksLane = inLanes(CHECKS_AT_ONCE), arrivalsLane = inLanes(ARRIVALS_AT_ONCE);
  const keptFor = (routineId: string): Kept | undefined => known.get(routineId);

  function keep(routineId: string, kept: Kept): void {
    known.set(routineId, kept);
    writeFileAtomic(fileOf(routineId), JSON.stringify(kept), { mode: 0o600 });
  }

  const step = (botId: string, event: RoutineAppEvent, which: AppEventRun["step"], memory: EventMemory, address?: string): Promise<EventRead> =>
    checksLane(() => deps.runEvent(botId, event, { step: which, memory, ...(address ? { address } : {}) }, AbortSignal.timeout(TIME_LIMIT_MS)));

  const start = (botId: string, event: RoutineAppEvent): Promise<EventBaseline> => step(botId, event, "start", {});

  const baseline = (event: RoutineAppEvent, { account, memory }: EventBaseline): Kept => ({ from: sourceOf(event), account, memory, queue: [] });

  function promptFor(routine: Routine, event: RoutineAppEvent, kept: Kept, test: boolean): { prompt: string; count: number } {
    const blocks = kept.queue.map(({ at, item }) => eventBlock({ appName: deps.appName(event.app), eventName: event.says },
      { id: idOf(item), receivedAt: at, test, data: item && typeof item === "object" ? item as Record<string, unknown> : { value: item } }));
    let prompt = eventPrompt(routine.prompt, blocks[0]!), count = 1;
    for (const block of blocks.slice(1)) {
      const merged = mergeEventBlock(prompt, block);
      if (merged === null) break;
      prompt = merged;
      count += 1;
    }
    return { prompt, count };
  }

  function failed(routine: Routine, event: RoutineAppEvent, kept: Kept, error: unknown): RoutineCheckResult {
    const reason = error instanceof Error ? error.message : String(error), fails = (kept.fails ?? 0) + 1;
    const tooMany = error instanceof AppReadError && error.status === 429;
    const waits = tooMany || fails >= STUCK_AFTER ? Math.min(RETRY_FIRST_MS * 2 ** Math.max(0, fails - STUCK_AFTER), RETRY_MAX_MS) : EVERY_MS;
    const trouble = `Couldn't check ${deps.appName(event.app)}: ${reason}`;
    keep(routine.id, { ...kept, fails, trouble, retryAt: now() + waits });
    if (fails === STUCK_AFTER) deps.stuck?.(routine, deps.appName(event.app), reason, fails);
    return { trouble, wakeAt: now() + waits };
  }

  function runQueue(routine: Routine, event: RoutineAppEvent, kept: Kept, dryRun = false): RoutineCheckResult {
    const { prompt, count } = promptFor(routine, event, kept, dryRun);
    const key = `${KEY_PREFIX}${routine.id}:${randomUUID()}`;
    if (!dryRun) {
      try { keep(routine.id, { ...kept, pending: { key, at: now(), count } }); } catch (error) {
        known.set(routine.id, kept);
        throw error;
      }
    }
    return { run: { key, prompt }, wakeAt: now() + EVERY_MS };
  }

  const again = (): RoutineCheckResult => ({ held: true, wakeAt: now() + EVERY_MS });
  const running = (kept: Kept | undefined): boolean => kept?.pending !== undefined && now() - kept.pending.at <= PENDING_MS;

  async function check(routine: Routine, { hold, manual, dryRun }: Parameters<RoutineChecks["check"]>[1]): Promise<RoutineCheckResult> {
    const event = routine.probe!.event!;
    if (hold) return again();
    if (keptFor(routine.id)?.signedUp && !dryRun) await signOff(routine.id);
    let kept = keptFor(routine.id);
    if (kept?.from !== sourceOf(event)) kept = undefined;
    if (running(kept) && !dryRun) return again();
    if (kept?.retryAt !== undefined && now() < kept.retryAt && !manual) return { held: true, wakeAt: kept.retryAt, ...(kept.trouble ? { trouble: kept.trouble } : {}) };
    const save = dryRun ? () => {} : (next: Kept) => keep(routine.id, next);
    if (!kept?.queue.length) {
      const before = kept;
      try {
        const read = before && await step(routine.botId, event, "read", before.memory);
        if (!read || read.account !== before.account) {
          save(baseline(event, await start(routine.botId, event)));
          return again();
        }
        kept = { from: before.from, account: read.account, memory: read.memory, queue: read.items.filter((item) => passes(item, event.filter)).slice(0, QUEUE_MAX).map((item) => ({ at: now(), item })) };
      } catch (error) {
        if (dryRun) return { trouble: (error as Error).message };
        return failed(routine, event, before ?? { from: "", account: "", memory: {}, queue: [] }, error);
      }
    }
    if (!kept.queue.length) {
      save(kept);
      return again();
    }
    return runQueue(routine, event, kept, dryRun);
  }

  async function signOff(routineId: string): Promise<void> {
    const kept = keptFor(routineId);
    if (!kept?.signedUp) return;
    const { signedUp, ...rest } = kept;
    keep(routineId, rest);
    if (signedUp.scriptBehind !== false) deps.scriptStartsOver(routineId);
    await tellAppToStop(signedUp, kept.memory);
  }

  async function tellAppToStop({ token, address, botId, event }: SignedUp, memory: EventMemory): Promise<void> {
    await instantEvents().path(token, false).catch(() => {});
    await step(botId, event, "stop", memory, address).catch((error: unknown) => console.warn(`routines: ${event.app} still has an address of a routine that no longer listens: ${(error as Error).message}`));
  }

  async function signUp(routineId: string, botId: string, event: RoutineAppEvent, base: string): Promise<void> {
    await signOff(routineId);
    const token = randomBytes(32).toString("hex"), from = sourceOf(event), before = keptFor(routineId);
    const signedUp: SignedUp = { token, address: `${base}/${token}`, botId, event, renewedAt: now() };
    const fresh: Kept = { from, account: "", memory: {}, queue: before?.from === from ? before.queue : [], ...(before?.from === from && before.pending ? { pending: before.pending } : {}) };
    await instantEvents().path(token, true);
    if (!deps.routine(routineId)) return void await instantEvents().path(token, false);
    keep(routineId, { ...fresh, signedUp });
    try {
      const { account, memory } = await step(botId, event, "start", {}, signedUp.address);
      const kept = keptFor(routineId);
      if (kept?.signedUp?.token !== token) return await tellAppToStop(signedUp, memory);
      keep(routineId, { ...kept, account, memory: { ...kept.memory, ...memory } });
    } catch (error) {
      if (keptFor(routineId)) keep(routineId, { ...fresh, queue: keptFor(routineId)!.queue });
      await instantEvents().path(token, false).catch(() => {});
      throw error;
    }
  }

  async function renew(routineId: string, { token, address, botId, event }: SignedUp): Promise<void> {
    const read = await instantEvents().path(token, true).then(() => step(botId, event, "renew", keptFor(routineId)?.memory ?? {}, address))
      .catch((error: unknown): undefined => { console.warn(`routines: ${event.app} didn't renew an event: ${(error as Error).message}`); });
    const kept = keptFor(routineId);
    if (kept?.signedUp?.token === token) keep(routineId, { ...kept, memory: { ...kept.memory, ...read?.memory }, signedUp: { ...kept.signedUp, scriptBehind: true, renewedAt: read ? now() : now() - RENEW_MS + RETRY_MAX_MS } });
  }

  const signedUpTo = (routineId: string, event: RoutineAppEvent, base: string): boolean => {
    const kept = keptFor(routineId);
    return kept?.from === sourceOf(event) && kept.signedUp !== undefined && kept.signedUp.address === `${base}/${kept.signedUp.token}`;
  };

  function scriptIsDue(routineId: string, kept: Kept, signedUp: SignedUp, backAt: number): boolean {
    const homeWasAway = signedUp.homeBackAt !== undefined && signedUp.homeBackAt !== backAt;
    if (signedUp.homeBackAt === backAt && !signedUp.scriptBehind) return false;
    keep(routineId, { ...kept, signedUp: { ...signedUp, homeBackAt: backAt, scriptBehind: false } });
    if (!homeWasAway) deps.scriptStartsOver(routineId);
    return true;
  }

  async function checkPushed(routine: Routine, context: Parameters<RoutineChecks["check"]>[1], script: (() => Promise<RoutineCheckResult>) | undefined): Promise<RoutineCheckResult> {
    const event = routine.probe!.event!, { hold, dryRun, manual } = context;
    const byScript = async (): Promise<RoutineCheckResult> => {
      const result = await script!(), kept = keptFor(routine.id);
      if (result.run && kept?.signedUp) keep(routine.id, { ...kept, signedUp: { ...kept.signedUp, lookKey: result.run.key } });
      return result.run || result.trouble ? { ...result, wakeAt: now() + EVERY_MS } : { ...result, ...again() };
    };
    if (dryRun) return script ? script() : again();
    if (hold) return again();
    const instant = await instantEvents().view().catch(() => null), before = keptFor(routine.id);
    if (instant && !instant.on) await signOff(routine.id);
    else if (instant?.address && !signedUpTo(routine.id, event, instant.address) && (manual || now() >= (before?.retryAt ?? 0))) {
      try {
        await signUp(routine.id, routine.botId, event, instant.address);
        if (script) return await byScript();
      } catch (error) {
        const result = failed(routine, event, { ...keptFor(routine.id) ?? { account: "", memory: {}, queue: [] }, from: sourceOf(event), ...(before?.fails ? { fails: before.fails } : {}) }, error);
        return script ? await byScript() : result;
      }
    }
    const kept = keptFor(routine.id);
    if (running(kept)) return again();
    if (kept?.signedUp && now() - kept.signedUp.renewedAt >= RENEW_MS) await renew(routine.id, kept.signedUp);
    const ready = keptFor(routine.id);
    if (ready?.queue.length && ready.from === sourceOf(event)) return runQueue(routine, event, ready);
    if (ready?.signedUp) return script && instant && scriptIsDue(routine.id, ready, ready.signedUp, instant.backAt) ? byScript() : again();
    if (script) return byScript();
    return { ...again(), trouble: ready?.trouble ?? `${deps.appName(event.app)} can only tell Tako at a public address, and instant events is ${instant?.on ? "not ready yet" : "off"}.` };
  }

  function lookAgain(key: string): void {
    const [routineId, kept] = [...known].find(([, one]) => one.signedUp?.lookKey === key) ?? [];
    if (routineId && kept) keep(routineId, { ...kept, signedUp: { ...kept.signedUp!, homeBackAt: 0 } });
  }

  async function arrived(token: string, { method, headers, query, body }: SentRequest): Promise<EventReply> {
    const [routineId, before] = [...known].find(([, kept]) => kept.signedUp?.token === token) ?? [];
    if (!routineId || !before) throw new DeviceLinkError(410, "No automation listens there.");
    const refuseBeyond = (count: number) => { if (count > QUEUE_MAX) throw new DeviceLinkError(429, "Too much is waiting for this automation."); };
    refuseBeyond(before.queue.length + 1);
    const { botId, event, address } = before.signedUp!;
    const sent = { method, headers, queryParams: query, rawBody: body, body: bodyOf(body, headers["content-type"]) };
    const read = await arrivalsLane(() => deps.runEvent(botId, event, { step: "read", memory: before.memory, address, sent }, AbortSignal.timeout(TIME_LIMIT_MS)));
    const kept = keptFor(routineId);
    if (kept?.signedUp?.token !== token) throw new DeviceLinkError(410, "No automation listens there.");
    const items = read.reply || !deps.routine(routineId)?.enabled ? [] : read.items.filter((item) => passes(item, event.filter));
    refuseBeyond(kept.queue.length + items.length);
    keep(routineId, { ...kept, signedUp: { ...kept.signedUp, scriptBehind: true }, memory: { ...kept.memory, ...read.memory }, queue: [...kept.queue, ...items.map((item) => ({ at: now(), item }))] });
    if (items.length) deps.wake(routineId);
    return read.reply ?? { status: 200 };
  }

  function forget(routineId: string): void {
    const kept = keptFor(routineId);
    known.delete(routineId);
    rmSync(fileOf(routineId), { force: true });
    if (kept?.signedUp) void tellAppToStop(kept.signedUp, kept.memory);
  }

  function startsOf({ id, probe, enabled }: Pick<Routine, "id" | "probe" | "enabled">): RoutineStarts | undefined {
    const event = probe?.event;
    if (!event) return undefined;
    if (deps.wayOf(event.app, event.name) === "check") return "minute";
    if (keptFor(id)?.signedUp && keptFor(id)!.from === sourceOf(event)) return "now";
    const { on, address } = deps.instant()?.known() ?? {};
    if (address && !enabled) return "now";
    return !probe.code ? "waits" : on ? "minute" : "minute-or-now";
  }

  function done(key: string, dealtWith: boolean): void {
    const routineId = key.slice(KEY_PREFIX.length).split(":")[0]!, kept = keptFor(routineId);
    if (kept?.pending?.key !== key) return;
    const { pending, ...rest } = kept;
    keep(routineId, { ...rest, queue: dealtWith ? kept.queue.slice(pending.count) : kept.queue });
  }

  const checks: RoutineChecks = {
    check,
    release: (key) => done(key, false),
    settled: (run) => { if (hasEnded(run)) done(run.checkKey!, dealtWith(run)); },
  };

  return {
    checks, checkPushed, lookAgain, start, signUp, arrived, forget, startsOf,
    async keepStart(routineId: string, event: RoutineAppEvent, started: EventBaseline): Promise<void> {
      await signOff(routineId);
      keep(routineId, baseline(event, started));
    },
    async signOffUnwatched(): Promise<void> {
      const { on } = instantEvents().known();
      for (const [routineId, kept] of known) {
        const routine = deps.routine(routineId);
        if (routine && !routine.probe?.event) forget(routineId);
        else if (routine && kept.signedUp && (!on || !routine.enabled)) await signOff(routineId);
      }
    },
  };
}

export type RoutineEvents = ReturnType<typeof createRoutineEvents>;

export function withEvents(inner: RoutineChecks, { checks, checkPushed, lookAgain }: Pick<RoutineEvents, "checks" | "checkPushed" | "lookAgain">, wayOf: RoutineEventsDeps["wayOf"]): RoutineChecks {
  return {
    check(routine, context) {
      const { event, code } = routine.probe ?? {};
      if (!event) return inner.check(routine, context);
      if (wayOf(event.app, event.name) === "check") return checks.check(routine, context);
      return checkPushed(routine, context, code === undefined ? undefined : () => inner.check({ ...routine, probe: appsProbe(code) }, context));
    },
    release(key) {
      if (key.startsWith(KEY_PREFIX)) return checks.release(key);
      lookAgain(key);
      inner.release(key);
    },
    settled(run) {
      if (run.checkKey?.startsWith(KEY_PREFIX)) return checks.settled(run);
      if (run.checkKey && hasEnded(run) && !dealtWith(run)) lookAgain(run.checkKey);
      inner.settled(run);
    },
  };
}
