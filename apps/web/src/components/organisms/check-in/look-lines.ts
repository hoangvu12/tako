import { clock } from "@/lib/automations";
import { activeLocale, t } from "@/lib/i18n";
import { upperFirst } from "@/lib/lower-first";
import { localDay } from "@/lib/transcript-derivations";
import { formatCost } from "@/lib/usage-trace";
import { LOOK_HOURS, type CheckInLook, type CheckInRead, type CheckInWake, type LooksPerDay } from "../../../../../../packages/shared/check-in";

const DAYS_BY_WEEKDAY = 7;

const listed = (parts: string[], type: "conjunction" | "unit") => new Intl.ListFormat(activeLocale(), { style: type === "unit" ? "short" : "long", type }).format(parts);

function whenBefore(at: number, now: number): string {
  const days = localDay(now) - localDay(at);
  if (days <= 0) return clock(at);
  if (days < DAYS_BY_WEEKDAY) return `${new Date(at).toLocaleDateString(activeLocale(), { weekday: "short" })} ${clock(at)}`;
  return new Date(at).toLocaleDateString(activeLocale(), { month: "short", day: "numeric" });
}

export function lookWhen(at: number, now = Date.now()): string {
  return localDay(now) <= localDay(at) ? upperFirst(t("automations.time.today", { time: clock(at) })) : whenBefore(at, now);
}

export const lookCost = (usd: number | null): string => (usd === 0 ? "$0.00" : formatCost(usd));

export function lookHours(looksPerDay: LooksPerDay): string {
  if (looksPerDay === 12) return t("checkIn.looks.dayAndNight");
  const hours = LOOK_HOURS[looksPerDay].map((hour) => clock(new Date(2000, 0, 1, hour).getTime(), true).replace(" ", "\u00a0"));
  return t("checkIn.looks.around", { times: listed(hours, "conjunction") });
}

export function outcomeLine({ outcome }: Pick<CheckInLook, "outcome">): string {
  switch (outcome.kind) {
    case "told": return t("checkIn.outcome.told", { about: outcome.about });
    case "waits": return outcome.until === undefined ? t("checkIn.outcome.waitsForChat", { about: outcome.about }) : t("checkIn.outcome.waits", { time: clock(outcome.until), about: outcome.about });
    case "did": return t("checkIn.outcome.did");
    case "quiet": return t("checkIn.outcome.quiet");
    case "skipped": return t("checkIn.outcome.nothingNew");
    case "failed": return t("checkIn.outcome.failed", { error: outcome.error });
    case "paused": return t("checkIn.paused");
  }
}

function promiseLine(due: string, lookAt: number): string {
  const [year, month, day] = due.split("-").map(Number);
  const days = localDay(new Date(year!, month! - 1, day).getTime()) - localDay(lookAt);
  if (days < 0) return t("checkIn.woke.promise.overdue");
  if (days === 0) return t("checkIn.woke.promise.today");
  return days === 1 ? t("checkIn.woke.promise.tomorrow") : t("checkIn.woke.promise.days", { count: days });
}

const senderName = (from: string): string => /^\s*"?(.*?)"?\s*<[^>]*>\s*$/.exec(from)?.[1] || from.replace(/[<>]/g, "");

function wokeLine(wake: CheckInWake, lookAt: number): string {
  if (wake.kind === "promise") return promiseLine(wake.due, lookAt);
  const time = whenBefore(wake.at, lookAt);
  if (wake.kind === "chat") return t("checkIn.woke.chat", { name: wake.name, time });
  return wake.from ? t("checkIn.woke.appFrom", { app: wake.name, from: senderName(wake.from), time }) : t("checkIn.woke.app", { app: wake.name, time });
}

function readName(read: CheckInRead): string {
  switch (read.kind) {
    case "app": return read.name;
    case "chat": return t("checkIn.read.chat", { name: read.name });
    case "promises": return t("checkIn.reads.promises");
    case "memory": return t("botPanel.memoryRow");
  }
}

function readLine({ read, outcome }: CheckInLook): string {
  if (read.length) return listed(read.map(readName), "unit");
  return t(outcome.kind === "skipped" || outcome.kind === "paused" ? "checkIn.read.noTurn" : "checkIn.read.nothing");
}

export function lookDetail(look: CheckInLook): Array<{ name: string; lines: string[] }> {
  return [
    { name: t("checkIn.detail.woke"), lines: look.wokeBy.map((wake) => wokeLine(wake, look.at)) },
    { name: t("checkIn.detail.read"), lines: [readLine(look)] },
    { name: t("checkIn.detail.refused"), lines: look.refused.map(({ app, action }) => t("checkIn.refused.call", { app, action })) },
  ].filter(({ lines }) => lines.length > 0);
}
