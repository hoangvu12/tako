import { LOOK_HOURS, type LooksPerDay } from "../../../packages/shared/check-in.ts";
import { localDate } from "../host/check-plan.ts";
import { isQuiet, localMinute, NIGHT, type QuietHours } from "../host/proactive-prefs.ts";
import { nextOccurrence } from "../routine-schedules.ts";

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

export interface ClockSettings {
  looksPerDay: LooksPerDay;
  timeZone: string;
  quiet: QuietHours | null;
}

const minuteOf = (clock: string): number => Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3, 5));

/** The same moment, or the end of the quiet hours it falls in: the person's own, else the night. */
export function afterQuiet(at: number, { quiet, timeZone }: Pick<ClockSettings, "quiet" | "timeZone">): number {
  const hours = quiet ?? NIGHT, minute = localMinute(at, timeZone);
  return isQuiet(hours, minute) ? at + ((minuteOf(hours.to) - minute + 1440) % 1440) * MINUTE : at;
}

/** When the next look runs. A time missed earlier today is still due; one from an earlier day is dropped. */
export function nextLookAt(clockedAt: number, now: number, settings: ClockSettings): number {
  const { looksPerDay, timeZone } = settings;
  const slotAfter = (at: number): number => nextOccurrence({ type: "cron", expression: `0 ${LOOK_HOURS[looksPerDay].join(",")} * * *`, timeZone }, at)!;
  const today = localDate(now, timeZone);
  let slot = slotAfter(Math.max(clockedAt, now - 2 * DAY));
  while (afterQuiet(slot, settings) <= now && localDate(afterQuiet(slot, settings), timeZone) !== today) slot = slotAfter(slot);
  return afterQuiet(slot, settings);
}
