import { LOOK_HOURS, REVIEW_HOUR, type LooksPerDay, type QuietHours } from "../../../packages/shared/check-in.ts";
import { localDate } from "../host/check-plan.ts";
import { isQuiet, localMinute, minutes } from "../host/proactive-prefs.ts";
import { nextOccurrence } from "../routine-schedules.ts";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const REVIEW_LATE_MS = 9 * HOUR;

export interface ClockSettings {
  looksPerDay: LooksPerDay;
  timeZone: string;
}

const nextAtHours = (hours: readonly number[], timeZone: string, after: number): number =>
  nextOccurrence({ type: "cron", expression: `0 ${hours.join(",")} * * *`, timeZone }, after)!;

export function localTime(at: number, timeZone: string): string {
  const minute = localMinute(at, timeZone), pad = (part: number) => String(part).padStart(2, "0");
  return `${localDate(at, timeZone)}T${pad(Math.floor(minute / 60))}:${pad(minute % 60)}`;
}

export function atLocalTime(local: string, timeZone: string): number {
  const wanted = Date.parse(`${local}Z`), offsetAt = (at: number) => Date.parse(`${localTime(at, timeZone)}Z`) - at;
  return wanted - offsetAt(wanted - offsetAt(wanted));
}

export function afterQuiet(at: number, { quiet, timeZone }: { quiet: QuietHours | null; timeZone: string }): number {
  const minute = localMinute(at, timeZone);
  return quiet && isQuiet(quiet, minute) ? at + ((minutes(quiet.to) - minute + 1440) % 1440) * MINUTE : at;
}

export function nextLookAt(slotsHandledUntil: number, now: number, settings: ClockSettings): number {
  const { looksPerDay, timeZone } = settings, today = localDate(now, timeZone);
  const missedOnEarlierDay = (slot: number): boolean => slot <= now && localDate(slot, timeZone) !== today;
  let slot = nextAtHours(LOOK_HOURS[looksPerDay], timeZone, Math.max(slotsHandledUntil, now - 2 * DAY));
  while (missedOnEarlierDay(slot)) slot = nextAtHours(LOOK_HOURS[looksPerDay], timeZone, slot);
  return slot;
}

export const nextReviewAt = (reviewedUntil: number, now: number, timeZone: string): number =>
  nextAtHours([REVIEW_HOUR], timeZone, Math.max(reviewedUntil, now - REVIEW_LATE_MS));
