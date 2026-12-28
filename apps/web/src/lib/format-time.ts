import { activeLocale } from "@/lib/i18n";

const DEVICE_CLOCK = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });

export function deviceHourCycle(): Intl.DateTimeFormatOptions["hourCycle"] {
  return DEVICE_CLOCK.resolvedOptions().hourCycle;
}

export const onOneLine = (words: string) => words.replaceAll(" ", "\u00a0");

let clock: { locale: string; offset: number; format: Intl.DateTimeFormat } | null = null;

export function formatTime(at: number) {
  const date = new Date(at);
  if (Number.isNaN(date.getTime())) return "Invalid Date";
  const locale = activeLocale();
  const offset = new Date().getTimezoneOffset();
  if (clock?.locale !== locale || clock.offset !== offset) clock = { locale, offset, format: new Intl.DateTimeFormat(locale, { hour: "numeric", minute: "2-digit", hourCycle: deviceHourCycle() }) };
  return clock.format.format(date);
}
