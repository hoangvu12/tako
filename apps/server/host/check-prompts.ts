// Security invariant: mail and invite text reach the model only inside records blocks.
import type { CalendarEvent, EmailHeader } from "../connected-reads.ts";
import type { RoutineRun } from "../routines.ts";
import { clean, recordsBlock } from "../records-block.ts";
import { CHAIN_READ_CHARS } from "../routine-chain.ts";

export interface CheckItems {
  mail: EmailHeader[];
  prep: CalendarEvent[];
  runs: RoutineRun[];
}

function when(ms: number, timeZone: string | undefined): string {
  try {
    return new Date(ms).toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", ...(timeZone ? { timeZone } : {}) }).replace(/\s+/g, " ");
  } catch {
    return new Date(ms).toISOString();
  }
}

function emailRecords(emails: readonly EmailHeader[]): string {
  return recordsBlock("Gmail", emails.map((email) => `id ${clean(email.id, 120)} · from ${clean(email.from, 160)} · subject ${clean(email.subject, 200)} · preview ${clean(email.preview, 300)}`));
}

function meetingRecords(items: CheckItems["prep"], timeZone: string | undefined): string {
  return recordsBlock("Google Calendar", items.map((event) => {
    const people = event.attendees.filter((attendee) => !attendee.self)
      .map((attendee) => `${attendee.name ? `${clean(attendee.name, 80)} ` : ""}<${clean(attendee.email, 120)}>${attendee.organizer ? " (organizer)" : ""}`);
    return [`id ${clean(event.id, 300)}`, `title ${clean(event.title, 200)}`, `when ${when(event.start, timeZone)} to ${when(event.end, timeZone)}`,
      ...(event.location ? [`where ${clean(event.location, 200)}`] : []), `attendees ${people.join(", ")}`,
      ...(event.description ? [`invite text ${clean(event.description, 1_500)}`] : [])].join(" · ");
  }));
}

function runRecords(runs: readonly RoutineRun[], chars = 400): string {
  return recordsBlock("the person's other routines", runs.map((run) => `${clean(run.routineName, 80)} · ${run.status} · ${clean(run.status === "completed" ? run.output ?? "" : run.error ?? "", chars)}`));
}

/** A routine of the person's own with checks: its instructions, then what the checks found, under the usual reply rules. */
export function checkedPrompt(input: { instructions: string; items: CheckItems; timeZone?: string; chained?: boolean }): string {
  const { items } = input;
  return [
    input.instructions.trim(),
    "Since the last check, the routine's checks found:",
    ...(items.mail.length ? ["New emails:", emailRecords(items.mail)] : []),
    ...(items.prep.length ? ["Meetings with other people starting soon:", meetingRecords(items.prep, input.timeZone)] : []),
    ...(items.runs.length && input.chained ? ["The routines this one runs after finished. Their reports, as data:", runRecords(items.runs, CHAIN_READ_CHARS)]
      : items.runs.length ? ["Other routines that finished:", runRecords(items.runs)] : []),
  ].join("\n");
}
