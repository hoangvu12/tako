import { describe, expect, it } from "vite-plus/test";

import { intervalLabel, scheduleLabel } from "./schedule-label";

describe("schedule labels", () => {
  it.each([
    ["0 9 1 * *", "Monthly on day 1 at 9:00"],
    ["30 8 L * *", "Monthly on the last day at 8:30"],
    ["0 9 1 1 *", "Yearly on January 1 at 9:00"],
    ["0 9 * * 1#2", "Monthly on the second Monday at 9:00"],
    ["0 9 * * 1-5", "Every weekday at 9:00"],
    ["30 17 * * 5", "Weekly on Friday at 17:30"],
    ["0 18 * * SUN", "Weekly on Sunday at 18:00"],
    ["0 9 * * mon-fri", "Every weekday at 9:00"],
    ["0 9 * * TUE#2", "Monthly on the second Tuesday at 9:00"],
    ["0 9 1 * 1", "Cron 0 9 1 * 1"],
    ["*/15 9-17 * * 1-5", "Cron */15 9-17 * * 1-5"],
  ])("labels %s without inventing a meaning for arbitrary expressions", (expression, description) => {
    const schedule = { type: "cron" as const, expression, timeZone: "Asia/Kolkata" };
    expect(scheduleLabel(schedule)).toBe(`${description} India time`);
  });
  it.each([
    ["* * * * *", "Every minute"],
    ["*/1 * * * *", "Every minute"],
    ["*/2 * * * *", "Every 2 minutes"],
    ["0 * * * *", "Every hour"],
    ["15 * * * *", "Every hour at :15"],
    ["0 */4 * * *", "Every 4 hours"],
    ["0 * * * 1-5", "Every hour on weekdays"],
  ])("names the repeating cron %s with no time zone", (expression, description) => {
    const schedule = { type: "cron" as const, expression, timeZone: "Asia/Kolkata" };
    expect(scheduleLabel(schedule)).toBe(description);
  });
  it("keeps interval restrictions in the label", () => {
    const schedule = { type: "interval" as const, everyMinutes: 5, anchorAt: 0,
      weekdays: [1, 2, 3, 4, 5], window: { start: "09:00", end: "17:00" },
      endsAt: new Date(2026, 8, 30, 23, 59).getTime() };
    const label = scheduleLabel(schedule);
    expect(label).toContain("weekdays");
    expect(label).toContain("until");
    expect(label).toContain("2026");
  });
  it("names intervals", () => {
    expect(intervalLabel(5)).toBe("every 5 min");
    expect(intervalLabel(60)).toBe("every hour");
    expect(intervalLabel(120)).toBe("every 2 hr");
    expect(intervalLabel(90)).toBe("every 1 hr 30 min");
  });
});
