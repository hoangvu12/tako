/** Dates and times in this process's own zone, which is the person's (time-zone.ts). */
const pad = (value: number) => String(value).padStart(2, "0");

export function localDay(at: number): string {
  const date = new Date(at);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function localMinute(at: number): string {
  const date = new Date(at);
  return `${localDay(at)} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** An ISO time that reads as the person's clock and still names one instant: "2026-12-24T08:00:00+07:00". */
export function localIso(at: number): string {
  const date = new Date(at);
  const offset = -date.getTimezoneOffset();
  const ahead = Math.abs(offset);
  return `${localDay(at)}T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}${offset < 0 ? "-" : "+"}${pad(Math.floor(ahead / 60))}:${pad(ahead % 60)}`;
}
