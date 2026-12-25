import { activeLocale } from "@/lib/i18n";
import { asShownTime } from "../../../../../../packages/shared/cards/travel";

const span = (options: Intl.DateTimeFormatOptions, from: string, to: string | undefined): string => {
  const format = new Intl.DateTimeFormat(activeLocale(), { ...options, timeZone: "UTC" });
  return to === undefined ? format.format(asShownTime(from)) : format.formatRange(asShownTime(from), asShownTime(to));
};

const CLOCK = { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" } as const;

export const clockSpan = (from: string, to?: string): string => span(CLOCK, from, to);
export const daySpan = (from: string, to?: string): string => span({ month: "short", day: "numeric" }, from, to);
export const clockTime = (at: string): string => span({ hour: "numeric", minute: "2-digit" }, at, undefined);
export const weekDay = (at: string): string => span({ weekday: "short", month: "short", day: "numeric" }, at, undefined);
