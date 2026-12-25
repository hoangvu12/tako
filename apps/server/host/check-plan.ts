import { createHash } from "node:crypto";

import type { CalendarEvent, EmailHeader } from "../connected-reads.ts";

const HOUR = 60 * 60_000;
export const PREP_LEAD_MS = 4 * HOUR;
export const LOOKAHEAD_MS = 36 * HOUR;
/** Emails one run sorts; any more since the last check wait for the next, newest first. */
export const TRIAGE_BATCH = 20;
export const EMAIL_MAX_AGE_MS = 24 * HOUR;
export const KEEP_MEETINGS_MS = 7 * 24 * HOUR;
/** How far back a routine's first mail check reads: the morning's mail, not only the last few minutes. */
export const FIRST_MAIL_LOOK_BACK_MS = 12 * HOUR;

/** What the checks remember about one meeting: ids and times only. */
export interface MeetingRecord {
  start: number;
  /** The other attendees' addresses, hashed: a changed guest list is a different meeting to prepare for. */
  fingerprint: string;
  /** Handed to a run for prep and not yet done. */
  prepStartedAt?: number;
  preppedAt?: number;
}

export const validZone = (zone: string | undefined): string | undefined => {
  if (!zone) return undefined;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: zone });
    return zone;
  } catch {
    return undefined;
  }
};

/** A meeting with someone else that the person has not declined. */
export function qualifies(event: CalendarEvent): boolean {
  return event.status !== "cancelled" && !event.allDay && !event.selfDeclined && event.attendees.some((attendee) => !attendee.self);
}

export function fingerprint(event: CalendarEvent): string {
  const others = event.attendees.filter((attendee) => !attendee.self).map((attendee) => attendee.email.toLowerCase()).sort();
  return createHash("sha256").update(others.join("\n")).digest("hex").slice(0, 32);
}

export function localDate(ms: number, timeZone: string | undefined): string {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: validZone(timeZone) ?? "UTC", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date(ms));
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((entry) => entry.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

const prepared = (event: CalendarEvent, record: MeetingRecord | undefined): boolean =>
  record?.start === event.start && (record.preppedAt !== undefined || record.prepStartedAt !== undefined);

export function meetingsToPrepare(input: { now: number; events: readonly CalendarEvent[]; meetings: Record<string, MeetingRecord> }): CalendarEvent[] {
  const { now, meetings } = input;
  return input.events.filter((event) => qualifies(event) && event.start > now && event.start - now <= PREP_LEAD_MS
    && !(prepared(event, meetings[event.id]) && meetings[event.id]!.fingerprint === fingerprint(event)));
}

export function nextPrepDueAt(input: { now: number; events: readonly CalendarEvent[]; meetings: Record<string, MeetingRecord> }): number | undefined {
  const times = input.events.filter((event) => qualifies(event) && !prepared(event, input.meetings[event.id]))
    .map((event) => event.start - PREP_LEAD_MS).filter((at) => at > input.now);
  return times.length ? Math.min(...times) : undefined;
}

export function pruneMeetings(meetings: Record<string, MeetingRecord>, now: number): Record<string, MeetingRecord> {
  return Object.fromEntries(Object.entries(meetings).filter(([, record]) => now - record.start <= KEEP_MEETINGS_MS));
}

export function keepNewest<T>(list: readonly T[], max: number): T[] {
  return list.length > max ? list.slice(list.length - max) : [...list];
}

/** Where the next mail check starts: the cursor, but never more than a day back; the first check reads the last 12 hours. */
export function emailSince(input: { now: number; emailCursor?: number }): number {
  if (input.emailCursor === undefined) return input.now - FIRST_MAIL_LOOK_BACK_MS;
  return Math.max(input.emailCursor, input.now - EMAIL_MAX_AGE_MS);
}

const MEETING_KEY_MAX = 256;
const hashed = (kind: string, value: string): string => `${kind}:${createHash("sha256").update(value).digest("hex").slice(0, 32)}`;

/** One key for a meeting however many of the person's calendars show it. */
export function meetingKey(event: CalendarEvent): string {
  if (!event.iCalUID) return hashed("sig", JSON.stringify([event.title.toLowerCase().replace(/\s+/g, " ").trim(), event.start, event.end]));
  const key = event.seriesId ? `${event.iCalUID}#${event.originalStart ?? event.id}` : event.iCalUID;
  return key.length > MEETING_KEY_MAX ? hashed("uid", key) : key;
}

export function isMine(event: CalendarEvent, address: string | undefined): boolean {
  if (event.ownedCalendar === true) return true;
  if (address === undefined) return false;
  return event.organizer?.toLowerCase() === address || event.attendees.some((attendee) => attendee.email.toLowerCase() === address);
}

/** The person's meetings, each once: a meeting several of their calendars show keeps the copy with the most guests, under
 * one key, and the person's own address marks them as the attendee who is themselves. */
export function mergeMeetings(events: readonly CalendarEvent[], address: string | undefined): CalendarEvent[] {
  const groups = new Map<string, CalendarEvent[]>();
  for (const event of events.filter((one) => isMine(one, address))) {
    const key = meetingKey(event);
    groups.set(key, [...(groups.get(key) ?? []), event]);
  }
  return [...groups].map(([key, group]) => {
    const live = group.filter((copy) => copy.status !== "cancelled");
    const pool = live.length > 0 ? live : group;
    const lead = pool.reduce((best, copy) => (copy.attendees.length > best.attendees.length || (copy.attendees.length === best.attendees.length && copy.id < best.id) ? copy : best));
    const attendees = lead.attendees.map((attendee) => ({ ...attendee, self: attendee.self || (address !== undefined && attendee.email.toLowerCase() === address) }));
    const mine = attendees.filter((attendee) => attendee.self);
    return { ...lead, id: key, attendees, selfDeclined: mine.length > 0 ? mine.every((attendee) => attendee.response === "declined") : lead.selfDeclined };
  }).sort((a, b) => a.start - b.start || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

export function planMail(input: { now: number; emails: readonly EmailHeader[] }): { batch: EmailHeader[]; quiet: EmailHeader[] } {
  const old = (email: EmailHeader): boolean => input.now - email.at > EMAIL_MAX_AGE_MS;
  return { batch: input.emails.filter((email) => !old(email)), quiet: input.emails.filter(old) };
}
