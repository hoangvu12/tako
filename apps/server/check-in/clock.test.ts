import { describe, expect, it } from "vite-plus/test";

import type { QuietHours } from "../../../packages/shared/check-in.ts";
import { afterQuiet, atLocalTime, nextLookAt, nextReviewAt } from "./clock.ts";

const HANOI = "Asia/Ho_Chi_Minh";
const at = (local: string) => Date.parse(`${local}:00+07:00`);
const threeTimes = { looksPerDay: 3, timeZone: HANOI } as const;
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
    expect(next("2026-12-20T08:00", "2026-12-26T06:00")).toBe("2026-12-26T08:00");
  });

  it("is every two hours, day and night", () => {
    const often = { looksPerDay: 12 } as const;
    expect(next("2026-12-26T21:00", "2026-12-26T21:00", often)).toBe("2026-12-26T22:00");
    expect(next("2026-12-26T22:00", "2026-12-26T22:01", often)).toBe("2026-12-27T00:00");
    expect(next("2026-12-27T00:00", "2026-12-27T00:01", often)).toBe("2026-12-27T02:00");
  });
});

describe("when the review at night runs", () => {
  const review = (reviewed: string, now: string) => new Date(nextReviewAt(at(reviewed), at(now), HANOI) + 7 * 3_600_000).toISOString().slice(0, 16);

  it("is at 3, once a night, and is made up for in the morning when the computer slept, not later", () => {
    expect(review("2026-12-26T03:00", "2026-12-26T20:00")).toBe("2026-12-27T03:00");
    expect(review("2026-12-26T03:00", "2026-12-27T05:30")).toBe("2026-12-27T03:00");
    expect(review("2026-12-26T03:00", "2026-12-27T11:30")).toBe("2026-12-27T03:00");
    expect(review("2026-12-26T03:00", "2026-12-27T13:00")).toBe("2026-12-28T03:00");
  });
});

it("reads a local day and time in the person's zone, on both sides of a clock change", () => {
  expect(atLocalTime("2026-12-26T10:00", HANOI)).toBe(at("2026-12-26T10:00"));
  expect(atLocalTime("2026-03-28T10:00", "Europe/Berlin")).toBe(Date.parse("2026-03-28T09:00:00Z"));
  expect(atLocalTime("2026-03-29T10:00", "Europe/Berlin")).toBe(Date.parse("2026-03-29T08:00:00Z"));
});
