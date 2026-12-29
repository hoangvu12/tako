import { clock } from "@/lib/automations";
import { activeLocale, t } from "@/lib/i18n";
import { upperFirst } from "@/lib/lower-first";
import { localDay } from "@/lib/transcript-derivations";
import { formatCost } from "@/lib/usage-trace";
import type { LocaleKey } from "@/locales";
import { LOOK_HOURS, type CheckInDid, type CheckInLook, type CheckInRead, type LooksPerDay } from "../../../../../../packages/shared/check-in";

const DAYS_BY_WEEKDAY = 7;

const listed = (parts: string[]) => new Intl.ListFormat(activeLocale(), { style: "short", type: "unit" }).format(parts);

type Run<T> = [T, ...T[]];

function inRuns<T>(items: readonly T[], belongs: (run: Run<T>, next: T) => boolean): Run<T>[] {
  const runs: Run<T>[] = [];
  for (const item of items) {
    const run = runs.at(-1);
    if (run && belongs(run, item)) run.push(item);
    else runs.push([item]);
  }
  return runs;
}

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
  const [first = "", second = "", third = ""] = LOOK_HOURS[looksPerDay].map((hour) => clock(new Date(2000, 0, 1, hour).getTime(), true).replace(" ", "\u00a0"));
  return looksPerDay === 3 ? t("checkIn.looks.hours.3", { first, second, third }) : t("checkIn.looks.hours.1", { first });
}

const ABOUT_IT = { listed: "checkIn.did.listed", updated: "checkIn.did.updated", finished: "checkIn.did.finished", dropped: "checkIn.did.dropped", prepared: "checkIn.did.prepared" } as const;
const TWO_IN_ONE: Partial<Record<string, LocaleKey>> = {
  "listed updated": "checkIn.did.listed",
  "listed prepared": "checkIn.did.listedAndPrepared",
  "updated prepared": "checkIn.did.updatedAndPrepared",
};
const EMAIL_ACTIONS = new Set(["send email", "send draft"]);
const sendsEmail = (action: string): boolean => EMAIL_ACTIONS.has(action.toLowerCase());

type Acted = Extract<CheckInDid, { kind: "acted" }>;
type AboutIt = Extract<CheckInDid, { kind: keyof typeof ABOUT_IT }>;
const isAboutIt = (did: CheckInDid): did is AboutIt => did.kind in ABOUT_IT;
const nameOf = (did: AboutIt): string => (did.kind === "prepared" ? did.title : did.name);
const inOne = (one: CheckInDid, next: CheckInDid | undefined): LocaleKey | undefined =>
  next && isAboutIt(one) && isAboutIt(next) && nameOf(one) === nameOf(next) ? TWO_IN_ONE[`${one.kind} ${next.kind}`] : undefined;

function actedLine({ app, action, to, isUnsure }: Acted): string {
  if (sendsEmail(action)) {
    if (to) return t(isUnsure ? "checkIn.did.maybeEmailedTo" : "checkIn.did.emailedTo", { app, to });
    return t(isUnsure ? "checkIn.did.maybeEmailed" : "checkIn.did.emailed", { app });
  }
  const line = to ? t("checkIn.did.actedTo", { app, action, to }) : t("checkIn.did.acted", { app, action });
  return isUnsure ? t("checkIn.did.unsure", { line }) : line;
}

const refusedLine = ({ app, action, why = "" }: CheckInLook["refused"][number]): string =>
  t("checkIn.refused.why", { step: sendsEmail(action) ? t("checkIn.did.notEmailed", { app }) : t("checkIn.did.acted", { app, action }), why });

function didLine([first, next]: Run<CheckInDid>): string {
  if (isAboutIt(first)) return t(inOne(first, next) ?? ABOUT_IT[first.kind], { name: nameOf(first) });
  return first.kind === "acted" ? actedLine(first) : t("checkIn.did.remembered", { text: first.text });
}

const didLines = (did: CheckInDid[]): string[] => inRuns(did, (run, next) => run.length === 1 && inOne(run[0], next) !== undefined).map(didLine);

function reviewLine(at: number, now: number): string {
  if (localDay(now) <= localDay(at)) return t("checkIn.outcome.reviewedYesterday");
  const reviewed = new Date(at);
  reviewed.setDate(reviewed.getDate() - 1);
  const isThisWeek = localDay(now) - localDay(at) < DAYS_BY_WEEKDAY - 1;
  return t("checkIn.outcome.reviewed", { day: reviewed.toLocaleDateString(activeLocale(), isThisWeek ? { weekday: "long" } : { month: "short", day: "numeric" }) });
}

function withoutMessageLine({ kind, about, at, did = [] }: CheckInLook, now: number): string {
  if (kind === "review") return reviewLine(at, now);
  if (kind === "first") return t("checkIn.outcome.first");
  if (kind === "new-app" && about) return t("checkIn.outcome.newApp", { apps: about });
  if (kind === "follow-up" && about) return t("checkIn.outcome.followUp", { about });
  const acted = did.find((one) => one.kind === "acted"), lines = didLines(did);
  const line = acted ? actedLine(acted) : lines[0];
  if (!line) return t("checkIn.outcome.quiet");
  return lines.length > 1 ? t("checkIn.outcome.didMore", { line, count: lines.length - 1 }) : line;
}

export function outcomeLine(look: CheckInLook, now = Date.now()): string {
  const { outcome } = look;
  switch (outcome.kind) {
    case "told": return t("checkIn.outcome.told", { about: outcome.about });
    case "waits": return outcome.until === undefined ? t("checkIn.outcome.waitsForChat", { about: outcome.about }) : t("checkIn.outcome.waits", { time: clock(outcome.until), about: outcome.about });
    case "did":
    case "quiet": return withoutMessageLine(look, now);
    case "skipped": return t("checkIn.outcome.nothingNew");
    case "failed": return t("checkIn.outcome.failed", { error: outcome.error });
    case "paused": return t("checkIn.paused");
  }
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
  if (read.length) return upperFirst(listed(read.map(readName)));
  return t(outcome.kind === "skipped" || outcome.kind === "paused" ? "checkIn.read.noTurn" : "checkIn.read.nothing");
}

export function lookDetail(look: CheckInLook): Array<{ name: string; lines: string[] }> {
  return [
    { name: t("checkIn.detail.asked"), lines: look.asked ?? [] },
    { name: t("checkIn.detail.read"), lines: [readLine(look)] },
    { name: t("checkIn.detail.found"), lines: look.found ?? [] },
    { name: t("checkIn.detail.did"), lines: didLines(look.did ?? []) },
    { name: t("checkIn.detail.refused"), lines: look.refused.filter(({ why }) => why).map(refusedLine) },
  ].filter(({ lines }) => lines.length > 0);
}

const nothingChanged = ({ outcome }: CheckInLook): boolean => outcome.kind === "skipped";

export const skipsTogether = (looks: CheckInLook[]): CheckInLook[][] => inRuns(looks, ([first], next) => nothingChanged(first) && nothingChanged(next));

export const skippedTimes = (looks: CheckInLook[]): string => listed(looks.map(({ at }) => lookWhen(at)));
