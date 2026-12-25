import { describe, expect, it } from "vite-plus/test";

import type { CalendarEvent, EmailHeader } from "../connected-reads.ts";
import {
  EMAIL_MAX_AGE_MS, emailSince, FIRST_MAIL_LOOK_BACK_MS, fingerprint, mergeMeetings, nextPrepDueAt, planMail, meetingsToPrepare, PREP_LEAD_MS,
} from "./check-plan.ts";

const MINUTE = 60_000;
const now = Date.parse("2026-10-22T08:00:00Z");
const meeting = (id: string, startsIn: number, extra: Partial<CalendarEvent> = {}): CalendarEvent => ({
  id, title: id, start: now + startsIn, end: now + startsIn + 30 * MINUTE, allDay: false, status: "confirmed", selfDeclined: false,
  attendees: [{ email: "me@x.test", self: true, organizer: true }, { email: "ada@x.test", self: false, organizer: false }], ownedCalendar: true, ...extra,
});
const email = (id: string, agoMs: number): EmailHeader => ({ id, threadId: `t-${id}`, at: now - agoMs, from: "Ada <ada@x.test>", subject: id, preview: "" });

describe("meetings", () => {
  it("prepares the meetings with others that start within 4 hours", () => {
    const due = meetingsToPrepare({ now, meetings: {}, events: [
      meeting("in-3h", 3 * 60 * MINUTE), meeting("in-5h", 5 * 60 * MINUTE), meeting("in-8m", 8 * MINUTE),
      meeting("solo", 60 * MINUTE, { attendees: [{ email: "me@x.test", self: true, organizer: true }] }),
      meeting("declined", 60 * MINUTE, { selfDeclined: true }), meeting("all-day", 60 * MINUTE, { allDay: true }),
    ] });
    expect(due.map((event) => event.id)).toEqual(["in-3h", "in-8m"]);
  });

  it("does not prep twice, but preps again when the guest list or the time changed", () => {
    const event = meeting("m", 2 * 60 * MINUTE);
    const prepped = { m: { start: event.start, fingerprint: fingerprint(event), preppedAt: now - MINUTE } };
    expect(meetingsToPrepare({ now, meetings: prepped, events: [event] })).toEqual([]);
    const moreGuests = { ...event, attendees: [...event.attendees, { email: "bo@x.test", self: false, organizer: false }] };
    expect(meetingsToPrepare({ now, meetings: prepped, events: [moreGuests] })).toHaveLength(1);
    expect(meetingsToPrepare({ now, meetings: prepped, events: [{ ...event, start: event.start + MINUTE }] })).toHaveLength(1);
  });

  it("names the next time a meeting needs prep, the only time worth waking for", () => {
    const event = meeting("m", 6 * 60 * MINUTE);
    expect(nextPrepDueAt({ now, events: [event], meetings: {} })).toBe(event.start - PREP_LEAD_MS);
    expect(nextPrepDueAt({ now, events: [event], meetings: { m: { start: event.start, fingerprint: "", preppedAt: now } } })).toBeUndefined();
    expect(nextPrepDueAt({ now, events: [meeting("solo", MINUTE * 300, { attendees: [] })], meetings: {} })).toBeUndefined();
  });

  it("shows a meeting several calendars carry once", () => {
    const copy = (id: string, guests: number): CalendarEvent => meeting(id, 60 * MINUTE, { iCalUID: "uid-1", attendees: [
      { email: "me@x.test", self: false, organizer: true }, ...Array.from({ length: guests }, (_, index) => ({ email: `g${index}@x.test`, self: false, organizer: false })),
    ] });
    const merged = mergeMeetings([copy("a", 1), copy("b", 3)], "me@x.test");
    expect(merged).toHaveLength(1);
    expect(merged[0]!.attendees).toHaveLength(4);
    expect(merged[0]!.attendees[0]!.self).toBe(true);
  });
});

describe("mail", () => {
  it("sends new mail to the AI and keeps day-old mail quiet", () => {
    const plan = planMail({ now, emails: [email("new", MINUTE), email("a day", EMAIL_MAX_AGE_MS), email("old", EMAIL_MAX_AGE_MS + MINUTE)] });
    expect([plan.batch, plan.quiet].map((list) => list.map((one) => one.id))).toEqual([["new", "a day"], ["old"]]);
  });

  it("starts from the cursor but never more than a day back, and a first check reads the last 12 hours", () => {
    expect(emailSince({ now })).toBe(now - FIRST_MAIL_LOOK_BACK_MS);
    expect(emailSince({ now, emailCursor: now - MINUTE })).toBe(now - MINUTE);
    expect(emailSince({ now, emailCursor: 0 })).toBe(now - EMAIL_MAX_AGE_MS);
  });
});
