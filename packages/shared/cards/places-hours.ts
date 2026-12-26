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
  nextChange?: { inDays: number; minuteOfDay: number };
}

const DAY = 1_440;
const LOOKS_AHEAD_DAYS = 7;
const DAYS = ["mo", "tu", "we", "th", "fr", "sa", "su"];
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const HOLIDAY_RULES_WITHOUT_KNOWN_DATES = /^(ph|sh)$/u;
const TIME = /^(\d{1,2}):(\d{2})$/u;
const SHUT = /^(off|closed)$/u;

function readDays(words: string): number[] | undefined {
  const days: number[] = [];
  for (const part of words.split(",")) {
    if (HOLIDAY_RULES_WITHOUT_KNOWN_DATES.test(part)) continue;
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

function clockIn(timeZone: string, atMs: number): { day: number; minute: number; dates: string[] } {
  const parts = (time: number) => Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone, weekday: "short", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
    .formatToParts(time).map(({ type, value }) => [type, value]));
  const now = parts(atMs);
  return {
    day: DAYS.indexOf(now.weekday!.slice(0, 2).toLowerCase()),
    minute: Number(now.hour) * 60 + Number(now.minute),
    dates: Array.from({ length: LOOKS_AHEAD_DAYS + 2 }, (_, index) => index - 1).map((days) => { const then = parts(atMs + days * 86_400_000); return `${then.month}-${then.day}`; }),
  };
}

export function openStateAt({ week, shutOn }: OpeningHours, timeZone: string, atMs: number): OpenState {
  const { day, minute, dates } = clockIn(timeZone, atMs);
  const spansIn = (inDays: number): OpenSpan[] => shutOn.includes(dates[inDays + 1]!) ? [] : week[(day + inDays + 7) % 7]!;
  for (const inDays of [-1, 0]) {
    const span = spansIn(inDays).find(([open, close]) => minute - inDays * DAY >= open && minute - inDays * DAY < close);
    if (!span) continue;
    let [lastDay, closes] = [inDays, span[1]];
    while (closes === DAY && lastDay < LOOKS_AHEAD_DAYS) {
      const runsOn = spansIn(lastDay + 1).find(([open]) => open === 0);
      if (!runsOn) break;
      [lastDay, closes] = [lastDay + 1, runsOn[1]];
    }
    if (closes === DAY && lastDay === LOOKS_AHEAD_DAYS) return { open: true };
    return { open: true, nextChange: { inDays: lastDay + Math.floor(closes / DAY), minuteOfDay: closes % DAY } };
  }
  for (let inDays = 0; inDays <= LOOKS_AHEAD_DAYS; inDays++) {
    const opens = spansIn(inDays).map(([open]) => open).filter((open) => inDays > 0 || open > minute).sort((a, b) => a - b)[0];
    if (opens !== undefined) return { open: false, nextChange: { inDays, minuteOfDay: opens } };
  }
  return { open: false };
}
