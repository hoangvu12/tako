import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";

import { writeFileAtomic } from "../atomic.ts";
import { READ_APP_NAMES, READ_APPS, SourceError, type CalendarEvent, type ConnectedReads, type ReadApp, type ReadState, type ReadTrouble } from "../connected-reads.ts";
import type { RoutineCheckContext } from "../routine-check-pacing.ts";
import type { Routine, RoutineCheckResult, RoutineChecks, RoutineRun } from "../routines.ts";
import {
  emailSince, fingerprint, keepNewest, LOOKAHEAD_MS, mergeMeetings, nextPrepDueAt, planMail, meetingsToPrepare, pruneMeetings, TRIAGE_BATCH, type MeetingRecord,
} from "./check-plan.ts";
import { afterRuns, nextHop } from "../routine-chain.ts";
import { dealtWith } from "../routine-outcomes.ts";
import { checkedPrompt, type CheckItems } from "./check-prompts.ts";

const MINUTE = 60_000;
const MAX_JUDGED = 1_000;
/** A run that took items and was never heard of again gives them back after this long. */
const PENDING_MS = 3 * 60 * MINUTE;
/** A read that keeps failing is tried again after 15 minutes doubled each time, at most 2 hours. */
const READ_RETRY_MS = 15 * MINUTE;
const READ_RETRY_MAX_MS = 2 * 60 * MINUTE;
export const CHECKS_FILE = "routine-checks.json";

const at = z.number().finite().nonnegative();
const id = z.string().min(1).max(512);
const mailbox = z.string().max(320);
const seenSchema = z.object({ mailCursor: at.optional(), judged: z.array(id).max(MAX_JUDGED).optional() });
const pendingSchema = z.object({
  at,
  mailbox: mailbox.optional(),
  mailCursor: at.optional(), mail: z.array(id).max(200), prep: z.array(id).max(50), runsCursor: at.optional(),
  /** The threads a draft may answer, each to its own sender: the run's emails, nothing else. */
  replies: z.array(z.object({ threadId: id, to: z.string().max(320) })).max(200),
  drafted: z.array(id).max(200).optional(),
});
const failureSchema = z.object({ since: at, count: z.number().int().min(1), lastAt: at });
const routineStateSchema = z.object({
  ...seenSchema.shape,
  otherMailboxes: z.record(mailbox, seenSchema).optional(),
  meetings: z.record(id, z.object({ start: at, fingerprint: z.string().max(64), prepStartedAt: at.optional(), preppedAt: at.optional() })).optional(),
  runsCursor: at.optional(),
  address: mailbox.optional(),
  pending: z.record(id, pendingSchema).optional(),
  failures: z.object({ gmail: failureSchema.optional(), googlecalendar: failureSchema.optional() }).optional(),
});
const fileSchema = z.object({ version: z.literal(1), routines: z.record(id, routineStateSchema) });
type RoutineState = z.infer<typeof routineStateSchema>;
type Pending = z.infer<typeof pendingSchema>;

export interface AppTrouble { app: ReadApp; why: ReadTrouble }

export interface RoutineChecksDeps {
  dataDir: string;
  reads: ConnectedReads;
  now?: () => number;
  /** The bot's AI refuses every tool outside a run's allowlist, so a read-and-draft run is safe on it. */
  fenced(botId: string): boolean;
  timeZone(): string | undefined;
  /** Every routine's runs, newest last. */
  runs(): RoutineRun[];
}

const ACTIVE = new Set(["queued", "running", "waiting"]);
const addressOf = (from: string): string => (/<([^<>\s]+)>/.exec(from)?.[1] ?? from).trim().toLowerCase();

const TROUBLE_SENTENCES: Record<ReadTrouble, (apps: string) => string> = {
  "signed-out": (apps) => `Couldn't read ${apps}. Reconnect it in Connected apps.`,
  "pick-account": (apps) => `Couldn't read ${apps}. Choose which account this bot uses in Connected apps.`,
  "home-offline": (apps) => `Couldn't read ${apps}: Home is offline. I'll try again once it's back.`,
  failed: (apps) => `Couldn't read ${apps}. I'll try again soon.`,
};

export function troubleSentence(trouble: readonly AppTrouble[]): string | undefined {
  const whys = [...new Set(trouble.map((one) => one.why))];
  return whys.map((why) => TROUBLE_SENTENCES[why](trouble.filter((one) => one.why === why).map((one) => READ_APP_NAMES[one.app]).join(" or "))).join(" ") || undefined;
}

const isTrouble = (state: ReadState): state is ReadTrouble => state !== "ready" && state !== "not-connected" && state !== "not-allowed";

function turnToMailbox(entry: RoutineState, address: string): void {
  if (entry.address !== undefined && entry.address !== address) {
    const { [address]: back, ...others } = entry.otherMailboxes ?? {};
    entry.otherMailboxes = { ...others, [entry.address]: { mailCursor: entry.mailCursor, judged: entry.judged } };
    Object.assign(entry, { mailCursor: back?.mailCursor, judged: back?.judged });
  }
  entry.address = address;
}

function seenIn(entry: RoutineState, address: string | undefined): z.infer<typeof seenSchema> {
  return address === undefined || address === entry.address ? entry : entry.otherMailboxes?.[address] ?? {};
}

export function createRoutineChecks(deps: RoutineChecksDeps): RoutineChecks & {
  /** The run with this key may write a draft answering this thread, to this address, once. */
  mayDraft(key: string, threadId: string, to: string | undefined): boolean;
  drafted(key: string, threadId: string): void;
} {
  const file = join(deps.dataDir, CHECKS_FILE);
  const now = deps.now ?? Date.now;
  let state: z.infer<typeof fileSchema> = { version: 1, routines: {} };
  try {
    const parsed = fileSchema.safeParse(JSON.parse(readFileSync(file, "utf8")));
    if (parsed.success) state = parsed.data;
    else console.warn(`checks: ${file} is not a checks file; starting fresh`);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") console.warn(`checks: ${file} is unreadable; starting fresh`);
  }
  const unsavedTestRuns = new Map<string, Pending>();

  const save = (): void => {
    try {
      writeFileAtomic(file, `${JSON.stringify(state)}\n`, { mode: 0o600 });
    } catch (error) {
      console.warn(`checks: could not save ${file}: ${error instanceof Error ? error.message : String(error)}`);
    }
  };
  const of = (routineId: string): RoutineState => (state.routines[routineId] ??= {});
  const ownerOf = (key: string): [string, Pending] | null => {
    for (const [routineId, entry] of Object.entries(state.routines)) {
      const pending = entry.pending?.[key];
      if (pending) return [routineId, pending];
    }
    return null;
  };

  const pendingOf = (key: string): Pending | undefined => ownerOf(key)?.[1] ?? unsavedTestRuns.get(key);

  function release(key: string): void {
    const owner = ownerOf(key);
    unsavedTestRuns.delete(key);
    if (!owner) return;
    const entry = of(owner[0]);
    for (const meeting of owner[1].prep) if (entry.meetings?.[meeting]) delete entry.meetings[meeting]!.prepStartedAt;
    delete entry.pending![key];
    save();
  }

  function commit(key: string): void {
    const owner = ownerOf(key);
    if (!owner) return;
    const [routineId, pending] = owner;
    const entry = of(routineId);
    const seen = seenIn(entry, pending.mailbox);
    if (pending.mailCursor !== undefined) seen.mailCursor = Math.max(seen.mailCursor ?? 0, pending.mailCursor);
    if (pending.runsCursor !== undefined) entry.runsCursor = Math.max(entry.runsCursor ?? 0, pending.runsCursor);
    seen.judged = keepNewest([...new Set([...(seen.judged ?? []), ...pending.mail])], MAX_JUDGED);
    for (const meeting of pending.prep) {
      const record = entry.meetings?.[meeting];
      if (!record) continue;
      delete record.prepStartedAt;
      record.preppedAt = now();
    }
    delete entry.pending![key];
    save();
  }

  function backOff(entry: RoutineState, app: ReadApp): void {
    const previous = entry.failures?.[app];
    entry.failures = { ...entry.failures, [app]: { since: previous?.since ?? now(), count: (previous?.count ?? 0) + 1, lastAt: now() } };
  }
  function failed(entry: RoutineState, app: ReadApp, error: unknown): AppTrouble {
    const why = error instanceof SourceError ? error.why : "failed";
    const solvedElsewhere = why !== "failed";
    if (!solvedElsewhere) backOff(entry, app);
    console.warn(`checks: could not read ${READ_APP_NAMES[app]}: ${error instanceof Error ? error.message : String(error)}`);
    return { app, why };
  }
  const readsBackOff = (entry: RoutineState, app: ReadApp): boolean => {
    const failure = entry.failures?.[app];
    return failure !== undefined && now() < failure.lastAt + Math.min(READ_RETRY_MAX_MS, READ_RETRY_MS * 2 ** (failure.count - 1));
  };
  const succeeded = (entry: RoutineState, app: ReadApp): void => {
    if (entry.failures?.[app]) delete entry.failures[app];
  };

  async function check(routine: Routine, context: RoutineCheckContext): Promise<RoutineCheckResult> {
    const entry: RoutineState = context.dryRun ? { ...structuredClone(of(routine.id)), pending: {} } : of(routine.id);
    const at = now();
    const checks = routine.checks ?? [];
    for (const [key, pending] of Object.entries(entry.pending ?? {})) {
      const run = deps.runs().find((candidate) => candidate.checkKey === key);
      if ((run && !ACTIVE.has(run.status)) || (!run && at - pending.at > PENDING_MS)) release(key);
    }
    const aiAllowed = !context.hold && (routine.access !== "read-and-draft" || deps.fenced(routine.botId));
    const trouble: AppTrouble[] = [];
    const items: CheckItems = { mail: [], prep: [], runs: [] };
    const pending: Omit<Pending, "at"> = { mail: [], prep: [], replies: [] };
    const held = new Set(Object.values(entry.pending ?? {}).flatMap((one) => [...one.mail, ...one.prep]));
    let wakeAt: number | undefined;
    const session = checks.includes("calendar") || checks.includes("mail") ? await deps.reads.open(routine.botId) : null;
    for (const app of session ? READ_APPS : []) {
      const state = session!.apps[app];
      if (isTrouble(state) && checks.includes(app === "gmail" ? "mail" : "calendar")) trouble.push({ app, why: state });
    }
    const readable = (app: ReadApp): boolean => session?.apps[app] === "ready" && !trouble.some((one) => one.app === app) && (context.manual || !readsBackOff(entry, app));
    if (session && readable("gmail")) {
      try {
        turnToMailbox(entry, await session.address());
        if (checks.includes("mail")) entry.mailCursor ??= emailSince({ now: at });
      } catch (error) {
        trouble.push(failed(entry, "gmail", error));
      }
    }

    if (session && checks.includes("calendar") && readable("googlecalendar")) {
      try {
        const meetings = mergeMeetings(await session.events(at - 60 * MINUTE, at + LOOKAHEAD_MS), entry.address);
        succeeded(entry, "googlecalendar");
        entry.meetings = pruneMeetings(entry.meetings ?? {}, at);
        const records = entry.meetings;
        const due = meetingsToPrepare({ now: at, events: meetings, meetings: records });
        const record = (event: CalendarEvent): MeetingRecord => (records[event.id] ??= { start: event.start, fingerprint: "" });
        for (const event of due) {
          const kept = record(event);
          if (kept.start !== event.start) Object.assign(kept, { start: event.start, preppedAt: undefined });
          if (held.has(event.id) || !aiAllowed) continue;
          items.prep.push(event);
          Object.assign(kept, { prepStartedAt: at, fingerprint: fingerprint(event) });
          pending.prep.push(event.id);
        }
        wakeAt = nextPrepDueAt({ now: at, events: meetings, meetings: records });
      } catch (error) {
        trouble.push(failed(entry, "googlecalendar", error));
      }
    }

    if (session && checks.includes("mail") && readable("gmail")) {
      try {
        const judged = new Set([...(entry.judged ?? []), ...held]);
        const { emails, unreadBeyondLimit, listTruncated } = await session.newMail({ since: emailSince({ now: at, emailCursor: entry.mailCursor }), seen: judged, limit: TRIAGE_BATCH });
        succeeded(entry, "gmail");
        const plan = planMail({ now: at, emails });
        pending.mailbox = entry.address;
        const advanced = unreadBeyondLimit || listTruncated ? undefined : at;
        if (plan.batch.length && aiAllowed) {
          items.mail = plan.batch;
          pending.mail = [...plan.batch.map((email) => email.id), ...plan.quiet.map((email) => email.id)];
          pending.replies = plan.batch.map((email) => ({ threadId: email.threadId, to: addressOf(email.from) }));
          if (advanced !== undefined) pending.mailCursor = advanced;
        } else {
          const sorted = plan.batch.length && context.hold ? [] : [...plan.batch, ...plan.quiet];
          entry.judged = keepNewest([...new Set([...(entry.judged ?? []), ...sorted.map((email) => email.id)])], MAX_JUDGED);
          if (advanced !== undefined && !(plan.batch.length && context.hold)) entry.mailCursor = advanced;
        }
      } catch (error) {
        trouble.push(failed(entry, "gmail", error));
      }
    }

    if (checks.includes("runs")) {
      const since = entry.runsCursor ?? routine.createdAt;
      const finished = routine.chain?.after?.length ? afterRuns(routine, deps.runs(), since)
        : deps.runs().filter((run) => run.routineId !== routine.id && run.finishedAt !== undefined && run.finishedAt > since && ["completed", "failed", "missed"].includes(run.status));
      if (finished.length && aiAllowed) {
        items.runs = finished;
        pending.runsCursor = at;
      } else if (!finished.length) entry.runsCursor = at;
    }

    let run: RoutineCheckResult["run"];
    if (items.mail.length + items.prep.length + items.runs.length > 0) {
      const key = `chk-${randomUUID()}`;
      if (context.dryRun) unsavedTestRuns.set(key, { at, ...pending });
      else entry.pending = { ...entry.pending, [key]: { at, ...pending } };
      run = {
        key,
        prompt: checkedPrompt({ instructions: routine.prompt, items, timeZone: deps.timeZone(), chained: Boolean(routine.chain?.after?.length) }),
        ...(items.runs.length && routine.chain?.after?.length ? { hops: nextHop(items.runs) } : {}),
      };
    }
    if (!context.dryRun) save();
    const sentence = troubleSentence(trouble);
    return { ...(run ? { run } : {}), ...(sentence ? { trouble: sentence } : {}), ...(wakeAt !== undefined ? { wakeAt } : {}) };
  }

  function settled(run: RoutineRun): void {
    const key = run.checkKey;
    if (!key) return;
    if (unsavedTestRuns.has(key) || !dealtWith(run)) release(key);
    else commit(key);
  }

  return {
    check, release, settled,
    mayDraft(key, threadId, to) {
      const pending = pendingOf(key);
      const target = pending?.replies.find((reply) => reply.threadId === threadId);
      return Boolean(target && !pending!.drafted?.includes(threadId) && (to === undefined || to.trim().toLowerCase() === target.to));
    },
    drafted(key, threadId) {
      const pending = pendingOf(key);
      if (!pending) return;
      pending.drafted = [...new Set([...(pending.drafted ?? []), threadId])];
      save();
    },
  };
}

