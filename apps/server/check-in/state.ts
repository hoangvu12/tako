import { z } from "zod";

import { CHECK_IN_OFF, LOOKS_PER_DAY, type CheckInHandIn, type CheckInLook, type CheckInMessageArgs, type LooksPerDay } from "../../../packages/shared/check-in.ts";
import { readSavedStateOrEmpty, writeFileAtomic } from "../atomic.ts";

const at = z.number().int().nonnegative();
const looksPerDay = z.union(LOOKS_PER_DAY.map((count) => z.literal(count))) as z.ZodType<LooksPerDay>;

export type EventMemories = Record<`${string}/${string}`, Record<string, unknown>>;

export interface SeenNews {
  since: number;
  unansweredSince: Record<string, number>;
  apps: EventMemories;
  wokenPromiseKeys: string[];
  knownApps?: string[];
}

export interface RunningLook {
  look: Omit<CheckInLook, "outcome">;
  threadId: string;
  seen: SeenNews;
  isOnlyGoingOn?: true;
  handIn?: CheckInHandIn;
  message?: CheckInMessageArgs;
}

export interface WaitingMessage {
  lookId: string;
  checkedAt?: number;
  message: CheckInMessageArgs;
}

export interface PressedOffer {
  at: number;
  title: string;
  press: "start" | "skip";
}

export interface PassAsked {
  itemId: string;
  lookInto: string;
  threadId: string;
  retryAt?: number;
}

export interface StartedPurchase {
  at: number;
  rule: string;
  what: string;
  isUnclear?: true;
}

export interface CheckInState {
  enabled: boolean;
  looksPerDay: LooksPerDay;
  pausedAt?: number;
  slotsHandledUntil: number;
  reviewedUntil: number;
  hasPlaceToGoOn: boolean;
  hasAskedWhatTheyDo: boolean;
  startingPointsKnown: boolean;
  seen: SeenNews;
  sent: Array<{ at: number; threadId: string }>;
  answeredAt: number;
  pressed: PressedOffer[];
  passes: PassAsked[];
  itemsLookedInto: string[];
  purchases: StartedPurchase[];
  running?: RunningLook;
  waiting?: WaitingMessage;
  looks: CheckInLook[];
}

const seen = z.object({ since: at, unansweredSince: z.record(z.string(), at), apps: z.record(z.string(), z.record(z.string(), z.unknown())), wokenPromiseKeys: z.array(z.string()), knownApps: z.array(z.string()).optional() });

const schema: z.ZodType<CheckInState, unknown> = z.object({
  enabled: z.boolean(),
  looksPerDay,
  pausedAt: at.optional(),
  slotsHandledUntil: at,
  reviewedUntil: at.default(0),
  hasPlaceToGoOn: z.boolean().default(false),
  hasAskedWhatTheyDo: z.boolean().default(false),
  startingPointsKnown: z.boolean(),
  seen,
  sent: z.array(z.object({ at, threadId: z.string() })),
  answeredAt: at,
  pressed: z.array(z.object({ at, title: z.string(), press: z.enum(["start", "skip"]) })).default([]),
  passes: z.array(z.object({ itemId: z.string(), lookInto: z.string(), threadId: z.string(), retryAt: at.optional() })).default([]),
  itemsLookedInto: z.array(z.string()).default([]),
  purchases: z.array(z.object({ at, rule: z.string(), what: z.string(), isUnclear: z.literal(true).optional() })).default([]),
  running: z.object({
    look: z.custom<RunningLook["look"]>((value) => Boolean(value)),
    threadId: z.string(),
    seen,
    isOnlyGoingOn: z.literal(true).optional(),
    handIn: z.custom<CheckInHandIn>((value) => Boolean(value)).optional(),
    message: z.custom<CheckInMessageArgs>((value) => Boolean(value)).optional(),
  }).optional(),
  waiting: z.object({ lookId: z.string(), checkedAt: at.optional(), message: z.custom<CheckInMessageArgs>((value) => Boolean(value)) }).optional(),
  looks: z.array(z.custom<CheckInLook>((value) => Boolean(value))),
});

const EMPTY: CheckInState = { ...CHECK_IN_OFF, slotsHandledUntil: 0, reviewedUntil: 0, hasPlaceToGoOn: false, hasAskedWhatTheyDo: false, startingPointsKnown: false, seen: { since: 0, unansweredSince: {}, apps: {}, wokenPromiseKeys: [] }, sent: [], answeredAt: 0, pressed: [], passes: [], itemsLookedInto: [], purchases: [], looks: [] };

export const readCheckIn = (file: string): CheckInState => readSavedStateOrEmpty(file, schema, EMPTY);
export const writeCheckIn = (file: string, state: CheckInState): void => writeFileAtomic(file, JSON.stringify(state), { mode: 0o600 });
