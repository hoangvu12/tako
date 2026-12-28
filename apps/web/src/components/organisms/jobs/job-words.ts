import type { KnownJob } from "../../../../../../packages/shared/known-jobs";
import { formatTime } from "@/lib/format-time";
import { activeLocale, t } from "@/lib/i18n";
import { daysAgo } from "@/lib/memory-library";

const SYSTEM_NAMES: Partial<Record<string, string>> = { win32: "Windows", darwin: "Mac", linux: "Linux" };
export const systemName = (system: string): string => SYSTEM_NAMES[system] ?? system;

export const jobCount = (count: number): string => (count === 1 ? t("botPanel.jobs.count.one") : t("botPanel.jobs.count.other", { count }));

export interface JobComputer { id: string; name: string; system: string; isReady: boolean }

export const computersOf = ({ ways }: KnownJob): JobComputer[] =>
  ways.flatMap(({ workedOn }) => workedOn.map(({ computerId, computer, system, lastAt, isReadyForRoutines }) => ({ id: computerId, name: computer, system, isReady: isReadyForRoutines, lastAt })))
    .sort((a, b) => b.lastAt - a.lastAt);

export function placeOf(job: KnownJob): string {
  if (job.on === "website") return t("botPanel.jobs.website", { name: job.where });
  const [computer, ...others] = computersOf(job);
  return others.length ? t("botPanel.jobs.programOnSeveral", { program: job.where, count: others.length + 1 })
    : t("botPanel.jobs.program", { program: job.where, computer: computer?.name ?? "" });
}

export const lastUsedAt = ({ usedAt, learnedAt }: KnownJob): number => usedAt ?? learnedAt;

export function usedOn(at: number, now: number): string {
  const ago = daysAgo(at, now);
  return ago <= 0 ? t("botPanel.jobs.usedToday") : ago === 1 ? t("botPanel.jobs.usedYesterday") : t("botPanel.jobs.usedOn", { day: dayOf(at, now) });
}

export function dayOf(at: number, now: number): string {
  const ago = daysAgo(at, now);
  if (ago <= 0) return t("chat.day.today");
  if (ago === 1) return t("chat.day.yesterday");
  const isThisYear = new Date(at).getFullYear() === new Date(now).getFullYear();
  return new Date(at).toLocaleDateString(activeLocale(), { month: "short", day: "numeric", ...(isThisYear ? {} : { year: "numeric" }) });
}

export const dayAndTime = (at: number, now: number): string => `${dayOf(at, now)} ${formatTime(at)}`;

const SECONDS_BEFORE_MINUTES = 90;

export function timeTaken(ms: number): string {
  const seconds = Math.max(1, Math.round(ms / 1_000));
  const [value, unit] = seconds < SECONDS_BEFORE_MINUTES ? [seconds, "second"] : [Math.round(seconds / 60), "minute"];
  return new Intl.NumberFormat(activeLocale(), { style: "unit", unit, unitDisplay: "long" }).format(value);
}

export type Readiness =
  | { state: "ready" }
  | { state: "done-once" }
  | { state: "on-some"; ready: string[]; others: string[] };

export function readinessOf(job: KnownJob): Readiness {
  if (!job.isReadyForRoutines) return { state: "done-once" };
  if (job.on === "website") return { state: "ready" };
  const computers = computersOf(job);
  const namesWhere = (isReady: boolean) => computers.filter((computer) => computer.isReady === isReady).map(({ name }) => name);
  const others = namesWhere(false);
  return others.length ? { state: "on-some", ready: namesWhere(true), others } : { state: "ready" };
}
