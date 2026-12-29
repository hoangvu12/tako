import { LOOK_TEXT_MAX_CHARS, type CheckInDid, type CheckInLook, type CheckInWake } from "../../../packages/shared/check-in.ts";
import type { PurchaseSummary } from "../../../packages/shared/purchase.ts";
import type { Step } from "../permissions/decide.ts";
import { localTime as localClock } from "./clock.ts";
import type { HelperNote } from "./helper-notes.ts";

const OUTSIDE_CHARS = 160;
const SAID_CHARS = 300;
const TOLD_SHOWN = 12;
const ACTED_SHOWN = 12;

type Acted = Extract<CheckInDid, { kind: "acted" }>;

export function actedLines(looksNewestFirst: ReadonlyArray<Pick<CheckInLook, "at" | "did">>, timeZone: string, isListed: (did: Acted) => boolean = () => true): string[] {
  return looksNewestFirst.flatMap(({ at, did = [] }) => [...did].reverse().flatMap((one) => (one.kind === "acted" && isListed(one)
    ? [`${localTime(at, timeZone)}, ${oneLine(`${one.app}: ${one.action}${one.to ? ` to ${one.to}` : ""}`)}${one.said ? `, "${one.said}"` : ""}${one.isUnsure ? " (not clear whether it worked)" : ""}`] : []))).slice(0, ACTED_SHOWN);
}

export function orderInWords({ input, target = "" }: Pick<Step, "input" | "target">): string {
  const { items, total } = input as PurchaseSummary;
  return oneLine(`${target}, ${total}: ${items.map(({ name, quantity }) => `${name} x${quantity}`).join(", ")}`);
}

export const oneLine = (text: string): string => text.replace(/\s+/g, " ").trim().slice(0, OUTSIDE_CHARS);

export const startOfText = (text: string): string => text.replace(/\s+/g, " ").trim().slice(0, SAID_CHARS);

export function cutForThem(text: string): string {
  const line = text.replace(/\s+/g, " ").trim();
  if (line.length <= LOOK_TEXT_MAX_CHARS) return line;
  const cut = line.slice(0, LOOK_TEXT_MAX_CHARS), lastSpace = cut.lastIndexOf(" ");
  return `${cut.slice(0, lastSpace > 0 ? lastSpace : LOOK_TEXT_MAX_CHARS - 1)}…`;
}

export const localTime = (at: number, timeZone: string): string => localClock(at, timeZone).replace("T", " ");

export function newsLine(wake: CheckInWake, timeZone: string): string {
  if (wake.kind === "chat") return `They wrote to ${wake.name} (${localTime(wake.at, timeZone)})`;
  if (wake.kind === "app" && wake.meeting) return `${oneLine(wake.meeting.title)}: ${wake.meeting.when === "soon" ? "starts" : "ended"} ${localTime(wake.at, timeZone)} (${wake.name})`;
  if (wake.kind === "app") return `${wake.name}${wake.from ? `, from ${oneLine(wake.from)}` : ""} (${localTime(wake.at, timeZone)})`;
  return `On the list, ${wake.checkAgain ? `to check again ${wake.checkAgain.replace("T", " ")}` : `due ${wake.due}`}: ${oneLine(wake.text)}`;
}

export function toldLines(looksNewestFirst: readonly CheckInLook[], timeZone: string): string[] {
  return looksNewestFirst.flatMap(({ at, outcome }) => (outcome.kind === "told" || outcome.kind === "waits" ? [`${localTime(at, timeZone)}: ${oneLine(outcome.about)}${outcome.kind === "waits" ? " (written, goes out later)" : ""}`] : [])).slice(0, TOLD_SHOWN);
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
