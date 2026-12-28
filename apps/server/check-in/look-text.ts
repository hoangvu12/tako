import type { CheckInLook, CheckInWake } from "../../../packages/shared/check-in.ts";
import { localDate } from "../host/check-plan.ts";
import { localMinute } from "../host/proactive-prefs.ts";
import type { HelperNote } from "./helper-notes.ts";

const OUTSIDE_CHARS = 160;
const TOLD_SHOWN = 12;

export const oneLine = (text: string): string => text.replace(/\s+/g, " ").trim().slice(0, OUTSIDE_CHARS);

export function localTime(at: number, timeZone: string): string {
  const minute = localMinute(at, timeZone), pad = (part: number) => String(part).padStart(2, "0");
  return `${localDate(at, timeZone)} ${pad(Math.floor(minute / 60))}:${pad(minute % 60)}`;
}

export function newsLine(wake: CheckInWake, timeZone: string): string {
  if (wake.kind === "chat") return `They wrote to ${wake.name} (${localTime(wake.at, timeZone)})`;
  if (wake.kind === "app") return `${wake.name}${wake.from ? `, from ${oneLine(wake.from)}` : ""} (${localTime(wake.at, timeZone)})`;
  return `On the list, due ${wake.due}: ${oneLine(wake.text)}`;
}

export function toldLines(looksNewestFirst: readonly CheckInLook[], timeZone: string): string[] {
  return looksNewestFirst.flatMap(({ at, outcome }) => (outcome.kind === "told" ? [`${localTime(at, timeZone)}: ${oneLine(outcome.about)}`] : [])).slice(0, TOLD_SHOWN);
}

export function helperNoteText(note: HelperNote, timeZone: string): string {
  return [
    `Look of ${localTime(note.at, timeZone)}`,
    `Found:\n${note.found}`,
    `Checked:\n${note.checked}`,
    ...(note.goOn ? [`Go on with:\n${note.goOn}`] : []),
    note.report ? `${note.isUnread ? "Reported, but the main bot was cut off before it finished with it. Report again what still holds and is not on the list or told yet" : "Reported"}:\n${note.report}` : `Stayed quiet: ${note.quietBecause ?? ""}`,
  ].join("\n\n");
}

export const block = (title: string, lines: readonly string[]): string[] => (lines.length ? [`${title}\n${lines.map((line) => `- ${line}`).join("\n")}`] : []);
