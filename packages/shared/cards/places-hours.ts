/** Minutes since midnight. `close` passes 1440 when the place shuts after midnight. */
export type OpenSpan = [open: number, close: number];

export interface OpeningHours {
  /** Seven days, Monday first. */
  week: OpenSpan[][];
  /** Days of the year the place is shut, as "MM-DD". */
  shutOn: string[];
}

export interface OpenState {
  open: boolean;
  /** When that changes next: days from today in the place's zone, and the minute of that day. Absent when it never does. */
  next?: { inDays: number; minute: number };
}

const DAY = 1_440;
const DAYS = ["mo", "tu", "we", "th", "fr", "sa", "su"];
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const HOLIDAYS = /^(ph|sh)$/u;
const TIME = /^(\d{1,2}):(\d{2})$/u;
const SHUT = /^(off|closed)$/u;

function readDays(words: string): number[] | undefined {
  const days: number[] = [];
  for (const part of words.split(",")) {
    if (HOLIDAYS.test(part)) continue;
    const [from, to = from, ...more] = part.split("-").map((day) => DAYS.indexOf(day));
    if (from === undefined || from < 0 || to < 0 || more.length) return undefined;
    for (let day = from; ; day = (day + 1) % 7) {
      days.push(day);
      if (day === to) break;
    }
  }
  return days;
}

function readSpans(words: string): OpenSpan[] | undefined {
  const spans: OpenSpan[] = [];
  for (const part of words.split(",")) {
    const [from, to, ...more] = part.split("-").map((time) => {
      const [, hour, minute] = TIME.exec(time) ?? [];
      const at = Number(hour) * 60 + Number(minute);
      return Number(minute) < 60 && at <= DAY ? at : undefined;
    });
    if (from === undefined || to === undefined || more.length) return undefined;
    spans.push([from, to > from ? to : to + DAY]);
  }
  return spans;
}

function readDates(words: string): string[] | undefined {
  const dates: string[] = [];
  let month = -1;
  for (const part of words.split(",")) {
    const [, name, day] = /^(?:([a-z]{3}) ?)?(\d{1,2})$/u.exec(part) ?? [];
    if (name) month = MONTHS.indexOf(name);
    if (month < 0 || !day || Number(day) < 1 || Number(day) > 31) return undefined;
    dates.push(`${String(month + 1).padStart(2, "0")}-${day.padStart(2, "0")}`);
  }
  return dates;
}

/** Reads the common part of OpenStreetMap's `opening_hours` wording, like "Tu-Su 10:00-18:00; Dec 25 off".
 * Public and school holidays are not known here, so their rules are skipped. Anything else it cannot read gives nothing. */
export function readOpeningHours(words: string): OpeningHours | undefined {
  const week: OpenSpan[][] = DAYS.map(() => []);
  const shutOn: string[] = [];
  for (const rule of words.toLowerCase().split(";").map((one) => one.trim().replace(/\s*([,-])\s*/gu, "$1")).filter(Boolean)) {
    if (rule === "24/7") {
      week.fill([[0, DAY]]);
      continue;
    }
    const cut = rule.lastIndexOf(" ");
    const [when, what] = cut < 0 ? ["", rule] : [rule.slice(0, cut), rule.slice(cut + 1)];
    if (when.split(",").every((part) => HOLIDAYS.test(part))) continue;
    const dates = SHUT.test(what) ? readDates(when) : undefined;
    if (dates) {
      shutOn.push(...dates);
      continue;
    }
    const days = when ? readDays(when) : DAYS.map((_, day) => day);
    const spans = SHUT.test(what) ? [] : readSpans(what);
    if (!days || !spans) return undefined;
    for (const day of days) week[day] = spans;
  }
  return week.some((spans) => spans.length) ? { week, shutOn } : undefined;
}

function clockIn(timeZone: string, at: number): { day: number; minute: number; dates: string[] } {
  const parts = (time: number) => Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone, weekday: "short", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
    .formatToParts(time).map(({ type, value }) => [type, value]));
  const now = parts(at);
  return {
    day: DAYS.indexOf(now.weekday!.slice(0, 2).toLowerCase()),
    minute: Number(now.hour) * 60 + Number(now.minute),
    dates: [-1, 0, 1, 2, 3, 4, 5, 6, 7].map((days) => { const then = parts(at + days * 86_400_000); return `${then.month}-${then.day}`; }),
  };
}

/** Whether a place with these hours is open at `at` (milliseconds since 1970) in its own time zone. */
export function openStateAt({ week, shutOn }: OpeningHours, timeZone: string, at: number): OpenState {
  const { day, minute, dates } = clockIn(timeZone, at);
  const spansIn = (inDays: number): OpenSpan[] => shutOn.includes(dates[inDays + 1]!) ? [] : week[(day + inDays + 7) % 7]!;
  if (week.every(([span]) => span?.[0] === 0 && span[1] >= DAY) && !shutOn.length) return { open: true };
  for (const inDays of [-1, 0]) {
    const span = spansIn(inDays).find(([open, close]) => minute - inDays * DAY >= open && minute - inDays * DAY < close);
    if (span) return { open: true, next: { inDays: Math.floor((span[1] + inDays * DAY) / DAY), minute: (span[1] + inDays * DAY) % DAY } };
  }
  for (let inDays = 0; inDays <= 7; inDays++) {
    const opens = spansIn(inDays).map(([open]) => open).filter((open) => inDays > 0 || open > minute).sort((a, b) => a - b)[0];
    if (opens !== undefined) return { open: false, next: { inDays, minute: opens } };
  }
  return { open: false };
}
