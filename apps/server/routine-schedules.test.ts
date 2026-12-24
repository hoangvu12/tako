import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { cleanSchedule, mergeScheduleUpdate, nextOccurrence, occurrenceAfterZoneMove, type RoutineScheduleInput } from "./routine-schedules.ts";

const NOW = Date.UTC(2026, 10, 13, 12, 0, 0);
const HOUR = 3_600_000;

describe("an interval schedule over POST /api/routines", () => {
  it("takes its start as epoch milliseconds, as the app sends it, and the scheduler runs it", () => {
    const schedule = cleanSchedule({ type: "interval", everyMinutes: 60, anchorAt: NOW + HOUR, weekdays: null, endsAt: null }, NOW);
    expect(schedule).toEqual({ type: "interval", everyMinutes: 60, anchorAt: NOW + HOUR });
    expect(nextOccurrence(schedule, NOW)).toBe(NOW + HOUR);
  });

  it("takes its start and end as RFC3339 with an offset, as a bot's routine tool writes them", () => {
    const schedule = cleanSchedule({ type: "interval", everyMinutes: 60, anchorAt: "2026-11-13T18:30:00+05:30", endsAt: "2026-11-20T13:00:00Z" }, NOW);
    expect(schedule).toEqual({ type: "interval", everyMinutes: 60, anchorAt: NOW + HOUR, endsAt: NOW + 7 * 24 * HOUR + HOUR });
    expect(nextOccurrence(schedule, NOW)).toBe(NOW + HOUR);
  });

  it("starts one interval from now when no start is given", () => {
    const schedule = cleanSchedule({ type: "interval", everyMinutes: 30 }, NOW);
    expect(schedule).toEqual({ type: "interval", everyMinutes: 30, anchorAt: NOW });
    expect(nextOccurrence(schedule, NOW)).toBe(NOW + 30 * 60_000);
  });

  it.each(["2026-11-13T18:30:00", "2026-02-30T09:00:00Z", "tomorrow", ""])("refuses the start %j", (anchorAt) => {
    expect(() => cleanSchedule({ type: "interval", everyMinutes: 60, anchorAt }, NOW)).toThrow("Choose a valid interval start time");
  });

  it("refuses an RFC3339 end before its start", () => {
    expect(() => cleanSchedule({ type: "interval", everyMinutes: 60, anchorAt: NOW, endsAt: "2026-11-12T00:00:00Z" }, NOW))
      .toThrow("Choose a valid interval end time after its start");
  });

  it("keeps the current start on an edit that only changes the cadence", () => {
    const current = cleanSchedule({ type: "interval", everyMinutes: 60, anchorAt: NOW - 5 * HOUR }, NOW);
    const merged = mergeScheduleUpdate(current, { type: "interval", everyMinutes: 120 } as RoutineScheduleInput);
    expect(cleanSchedule(merged, NOW)).toEqual({ type: "interval", everyMinutes: 120, anchorAt: NOW - 5 * HOUR });
  });
});

describe("a daily run after the clock moved from UTC to the person's zone", () => {
  afterEach(() => { vi.unstubAllEnvs(); });
  const EVERY_DAY = [0, 1, 2, 3, 4, 5, 6], MONDAY = [1];

  it.each([
    ["moves to the person's time later today", "Asia/Ho_Chi_Minh", "08:00", EVERY_DAY, "2026-12-23T18:00Z", "2026-12-24T08:00Z", "2026-12-23T08:00Z", "2026-12-24T01:00Z"],
    ["still comes today when the person's time has passed", "Asia/Ho_Chi_Minh", "08:00", EVERY_DAY, "2026-12-24T03:00Z", "2026-12-24T08:00Z", "2026-12-23T08:00Z", "2026-12-24T08:00Z"],
    ["does not come at night as well as the next evening", "Asia/Ho_Chi_Minh", "20:00", EVERY_DAY, "2026-12-24T14:00Z", "2026-12-24T20:00Z", "2026-12-23T20:00Z", "2026-12-25T13:00Z"],
    ["skips to tomorrow when today had its run", "America/New_York", "08:00", EVERY_DAY, "2026-12-24T09:00Z", "2026-12-25T08:00Z", "2026-12-24T08:00Z", "2026-12-25T13:00Z"],
    ["does not leave a day out when the last run was the evening before", "America/New_York", "02:00", EVERY_DAY, "2026-12-24T03:00Z", "2026-12-25T02:00Z", "2026-12-24T02:00Z", "2026-12-24T07:00Z"],
    ["keeps this week's run of a weekly one", "Asia/Ho_Chi_Minh", "20:00", MONDAY, "2026-12-21T14:00Z", "2026-12-21T20:00Z", "2026-12-14T20:00Z", "2026-12-21T20:00Z"],
    ["moves a new one that never ran", "Asia/Ho_Chi_Minh", "20:00", EVERY_DAY, "2026-12-24T14:00Z", "2026-12-24T20:00Z", null, "2026-12-25T13:00Z"],
  ])("%s", (_what, zone, time, weekdays, now, pending, lastRan, expected) => {
    vi.stubEnv("TZ", zone);
    const next = occurrenceAfterZoneMove({ type: "daily", time, weekdays }, Date.parse(pending), lastRan && Date.parse(lastRan) || null, Date.parse(now));
    expect(new Date(next!).toISOString()).toBe(new Date(expected).toISOString());
  });
});
