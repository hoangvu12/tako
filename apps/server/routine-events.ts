import { createHash, randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";

import type { AppEventWay } from "../../packages/shared/connected-apps.ts";
import type { RoutineAppEvent } from "../../packages/shared/routines.ts";
import { AppReadError, type AppDoor, type EventRead } from "./app-door/door.ts";
import type { EventMemory } from "./app-actions/runner-protocol.ts";
import { eventBlock, eventPrompt, mergeEventBlock } from "./app-events.ts";
import { writeFileAtomic } from "./atomic.ts";
import { appsProbe } from "./routine-app-script.ts";
import type { Routine, RoutineCheckResult, RoutineChecks } from "./routines.ts";

const KEY_PREFIX = "evt-";
const EVERY_MS = 60_000;
const AT_ONCE = 2;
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
}

export interface RoutineEventsDeps {
  dataDir: string;
  now?: () => number;
  runEvent: AppDoor["runEvent"];
  wayOf(app: string, event: string): AppEventWay | undefined;
  appName(app: string): string;
  stuck?(routine: Routine, app: string, reason: string, count: number): void;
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

export function createRoutineEvents(deps: RoutineEventsDeps) {
  const now = deps.now ?? Date.now;
  const folder = join(deps.dataDir, "routine-events");
  const fileOf = (routineId: string) => join(folder, `${routineId}.json`);
  const known = new Map<string, Kept>();
  const lanes: Promise<unknown>[] = Array.from({ length: AT_ONCE }, () => Promise.resolve());
  let asked = 0;

  function keptFor(routineId: string): Kept | undefined {
    if (!known.has(routineId)) try { known.set(routineId, JSON.parse(readFileSync(fileOf(routineId), "utf8")) as Kept); } catch { return undefined; }
    return known.get(routineId);
  }

  function keep(routineId: string, kept: Kept): void {
    known.set(routineId, kept);
    mkdirSync(folder, { recursive: true, mode: 0o700 });
    writeFileAtomic(fileOf(routineId), JSON.stringify(kept), { mode: 0o600 });
  }

  function inTurn<T>(work: () => Promise<T>): Promise<T> {
    const lane = asked++ % AT_ONCE;
    const done = lanes[lane]!.then(work);
    lanes[lane] = done.catch(() => {});
    return done;
  }

  const step = (botId: string, event: RoutineAppEvent, which: "start" | "read", memory: EventMemory): Promise<EventRead> =>
    inTurn(() => deps.runEvent(botId, event, { step: which, memory }, AbortSignal.timeout(TIME_LIMIT_MS)));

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

  async function check(routine: Routine, { hold, manual, dryRun }: Parameters<RoutineChecks["check"]>[1]): Promise<RoutineCheckResult> {
    const event = routine.probe!.event!;
    const again = (): RoutineCheckResult => ({ held: true, wakeAt: now() + EVERY_MS });
    if (hold) return again();
    let kept = keptFor(routine.id);
    if (kept?.from !== sourceOf(event)) kept = undefined;
    if (kept?.pending && now() - kept.pending.at <= PENDING_MS && !dryRun) return again();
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
    const { prompt, count } = promptFor(routine, event, kept, dryRun === true);
    const key = `${KEY_PREFIX}${routine.id}:${randomUUID()}`;
    save({ ...kept, pending: { key, at: now(), count } });
    return { run: { key, prompt }, wakeAt: now() + EVERY_MS };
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
    settled(run) {
      if (["completed", "failed", "cancelled", "missed"].includes(run.status)) done(run.checkKey!, run.status === "completed");
    },
  };

  return {
    checks,
    start,
    keepStart: (routineId: string, event: RoutineAppEvent, started: EventBaseline) => keep(routineId, baseline(event, started)),
    forget(routineId: string): void {
      known.delete(routineId);
      rmSync(fileOf(routineId), { force: true });
    },
  };
}

export type RoutineEvents = ReturnType<typeof createRoutineEvents>;

/** An app that has to be called back can't be asked, so its routine's own script reads it instead. */
export function withEvents(inner: RoutineChecks, events: RoutineChecks, wayOf: RoutineEventsDeps["wayOf"]): RoutineChecks {
  const read = (routine: Routine) => wayOf(routine.probe!.event!.app, routine.probe!.event!.name) === "check";
  return {
    check(routine, context) {
      if (routine.probe?.kind !== "event") return inner.check(routine, context);
      if (read(routine)) return events.check(routine, context);
      return inner.check({ ...routine, probe: appsProbe(routine.probe.code ?? "") }, context);
    },
    release: (key) => (key.startsWith(KEY_PREFIX) ? events : inner).release(key),
    settled: (run) => (run.checkKey?.startsWith(KEY_PREFIX) ? events : inner).settled(run),
  };
}
