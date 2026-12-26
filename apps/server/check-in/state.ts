import { z } from "zod";

import { CHECK_IN_OFF, LOOKS_PER_DAY, type CheckInLook, type CheckInMessageArgs, type LooksPerDay } from "../../../packages/shared/check-in.ts";
import { readSavedStateOrEmpty, writeFileAtomic } from "../atomic.ts";

const at = z.number().int().nonnegative();
const looksPerDay = z.union(LOOKS_PER_DAY.map((count) => z.literal(count))) as z.ZodType<LooksPerDay>;

/** Per app source, what its last reading left behind (event name to the package's own memory). */
export type AppMemory = Record<string, Record<string, unknown>>;

export interface SeenNews {
  since: number;
  apps: AppMemory;
  /** The due promises an earlier look already woke for. */
  promises: string[];
}

export interface RunningLook {
  look: Omit<CheckInLook, "outcome">;
  threadId: string;
  seen: SeenNews;
  message?: CheckInMessageArgs;
}

export interface CheckInState {
  enabled: boolean;
  looksPerDay: LooksPerDay;
  pausedAt?: number;
  /** Look times up to here are dealt with. */
  clockedAt: number;
  /** False from switching on until every app's starting point is known. */
  started: boolean;
  seen: SeenNews;
  sent: Array<{ at: number; threadId: string }>;
  answeredAt: number;
  running?: RunningLook;
  looks: CheckInLook[];
}

const seen = z.object({ since: at, apps: z.record(z.string(), z.record(z.string(), z.unknown())), promises: z.array(z.string()) });

const schema: z.ZodType<CheckInState> = z.object({
  enabled: z.boolean(),
  looksPerDay,
  pausedAt: at.optional(),
  clockedAt: at,
  started: z.boolean(),
  seen,
  sent: z.array(z.object({ at, threadId: z.string() })),
  answeredAt: at,
  running: z.object({
    look: z.custom<RunningLook["look"]>((value) => Boolean(value)),
    threadId: z.string(),
    seen,
    message: z.custom<CheckInMessageArgs>((value) => Boolean(value)).optional(),
  }).optional(),
  looks: z.array(z.custom<CheckInLook>((value) => Boolean(value))),
});

const EMPTY: CheckInState = { ...CHECK_IN_OFF, clockedAt: 0, started: false, seen: { since: 0, apps: {}, promises: [] }, sent: [], answeredAt: 0, looks: [] };

export const readCheckIn = (file: string): CheckInState => readSavedStateOrEmpty(file, schema, EMPTY);
export const writeCheckIn = (file: string, state: CheckInState): void => writeFileAtomic(file, JSON.stringify(state), { mode: 0o600 });
