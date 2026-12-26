import { CardRefusal } from "./card.ts";
import { readText } from "./read.ts";

export const isGiven = (value: unknown): boolean => value !== undefined && value !== null;

const DAY =/^\d{4}-\d{2}-\d{2}$/u;
const CLOCK = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/u;

function readShaped(value: unknown, at: string, shape: RegExp, example: string): string | undefined {
  const text = readText(value, at, 40);
  if (text === undefined) return undefined;
  if (!shape.test(text) || Number.isNaN(Date.parse(`${text}${shape === DAY ? "T00:00" : ""}Z`))) throw new CardRefusal(`${at}: must be written like "${example}".`);
  return text;
}

export const readDay = (value: unknown, at: string): string | undefined => readShaped(value, at, DAY, "2027-01-10");

export const readPlaceTime = (value: unknown, at: string): string | undefined => readShaped(value, at, CLOCK, "2027-01-10T10:00");

export function inOrder(first: string | undefined, second: string | undefined, at: string): void {
  if (first !== undefined && second !== undefined && second <= first) throw new CardRefusal(`${at}: must be after the one before it.`);
}

export function readOneOf<Choice extends string>(value: unknown, at: string, choices: readonly Choice[]): Choice | undefined {
  const text = readText(value, at, 40);
  if (text === undefined) return undefined;
  if (!(choices as readonly string[]).includes(text)) throw new CardRefusal(`${at}: must be one of ${choices.join(", ")}.`);
  return text as Choice;
}

const onOneClock = (dayOrPlaceTime: string): number => Date.parse(`${dayOrPlaceTime}${dayOrPlaceTime.includes("T") ? "" : "T00:00"}Z`);

export const minutesBetween = (from: string, to: string): number => Math.round((onOneClock(to) - onOneClock(from)) / 60_000);
export const daysBetween = (from: string, to: string): number => Math.round((onOneClock(to.slice(0, 10)) - onOneClock(from.slice(0, 10))) / 86_400_000);

export function writtenAsGiven(locale: string, options: Intl.DateTimeFormatOptions, from: string, to?: string): string {
  const format = new Intl.DateTimeFormat(locale, { ...options, timeZone: "UTC" });
  return to === undefined ? format.format(onOneClock(from)) : format.formatRange(onOneClock(from), onOneClock(to));
}
