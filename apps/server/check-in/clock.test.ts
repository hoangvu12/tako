import { describe, expect, it } from "vite-plus/test";

import type { QuietHours } from "../../../packages/shared/check-in.ts";
import { afterQuiet, nextLookAt } from "./clock.ts";

const HANOI = "Asia/Ho_Chi_Minh";
const at = (local: string) => Date.parse(`${local}:00+07:00`);
const threeTimes = { looksPerDay: 3, timeZone: HANOI, quiet: null } as const;
const next = (clocked: string, now: string, settings: Partial<Parameters<typeof nextLookAt>[2]> = {}) =>
  new Date(nextLookAt(at(clocked), at(now), { ...threeTimes, ...settings }) + 7 * 3_600_000).toISOString().slice(0, 16);

describe("when a message may go out", () => {
  const goes = (now: string, quiet: QuietHours | null) => afterQuiet(at(now), { quiet, timeZone: HANOI });

  it("is at once at any hour of the night while no quiet hours are set", () => {
    for (const hour of ["23:30", "03:00", "06:59"]) expect(goes(`2026-12-26T${hour}`, null)).toBe(at(`2026-12-26T${hour}`));
  });

  it("is when the person's quiet hours end", () => {
    expect(goes("2026-12-26T23:30", { from: "23:00", to: "07:00" })).toBe(at("2026-12-27T07:00"));
  });
});

describe("when the next look runs", () => {
  it("is at 8, 13 and 17 in the person's time zone, or only at 8", () => {
    expect(next("2026-12-26T07:30", "2026-12-26T07:30")).toBe("2026-12-26T08:00");
    expect(next("2026-12-26T08:00", "2026-12-26T08:01")).toBe("2026-12-26T13:00");
    expect(next("2026-12-26T13:00", "2026-12-26T13:01")).toBe("2026-12-26T17:00");
    expect(next("2026-12-26T17:00", "2026-12-26T17:01")).toBe("2026-12-27T08:00");
    expect(next("2026-12-26T08:00", "2026-12-26T08:01", { looksPerDay: 1 })).toBe("2026-12-27T08:00");
  });

  it("is still due when it was missed earlier today, and dropped when it was missed on an earlier day", () => {
    expect(next("2026-12-26T08:00", "2026-12-26T14:20")).toBe("2026-12-26T13:00");
    expect(next("2026-12-20T08:00", "2026-12-26T06:00", { quiet: { from: "01:00", to: "02:00" } })).toBe("2026-12-26T08:00");
  });

  it("waits for the end of quiet hours, also when they run past midnight", () => {
    expect(next("2026-12-26T06:00", "2026-12-26T06:00", { quiet: { from: "22:00", to: "09:30" } })).toBe("2026-12-26T09:30");
    expect(next("2026-12-26T09:30", "2026-12-26T09:31", { quiet: { from: "22:00", to: "09:30" } })).toBe("2026-12-26T13:00");
    expect(next("2026-12-26T13:00", "2026-12-26T13:01", { quiet: { from: "16:00", to: "06:15" } })).toBe("2026-12-27T06:15");
  });
});
