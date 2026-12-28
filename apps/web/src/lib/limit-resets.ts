import { lowerFirst } from "./lower-first";

import { NEAR_LIMIT_PERCENT, nearLimit, type EngineLimit, type LimitResetSchedule, type LimitWindowName, type LimitWindowUsage } from "../../../../packages/shared/limit-reset";
import { t } from "@/lib/i18n";
import { shownShare, type UsageDisplay } from "@/lib/usage-display";

export { AFTER_RESET_MS, nearLimit, NEAR_LIMIT_PERCENT, type EngineLimit, type LimitResetSchedule } from "../../../../packages/shared/limit-reset";

const names = new Map<string, string>();

export function engineName(engine: string): string {
  return names.get(engine) ?? (engine.charAt(0).toUpperCase() + engine.slice(1));
}

// a server that sends an engine's id as its name ("opencodeGo") reads as the product's own name
const KNOWN: Record<string, string> = { opencodeGo: "OpenCode Go", opencode: "OpenCode" };
function displayName(engine: string, name: string | undefined): string {
  return KNOWN[engine] && (!name || name === engine) ? KNOWN[engine] : name || engine;
}

export function limitsRememberingNames(reported: readonly EngineLimit[]): EngineLimit[] {
  const limits = reported.map((limit) => ({ ...limit, name: displayName(limit.engine, limit.name) }));
  for (const { engine, name } of limits) names.set(engine, name);
  return limits;
}

export function resetTime(at: number, now = Date.now()): string {
  const date = new Date(at);
  const sameDay = date.toDateString() === new Date(now).toDateString();
  return date.toLocaleString([], sameDay ? { hour: "numeric", minute: "2-digit" } : { weekday: "short", hour: "numeric", minute: "2-digit" });
}

export function limitLine(limit: EngineLimit, now = Date.now(), separator = " · ", display: UsageDisplay = "used"): string {
  const share = limit.blocked ? t("limits.atLimit", { engine: limit.name })
    : t(display === "left" ? "limits.left" : "limits.used", { engine: limit.name, percent: shownShare(limit.usedPercent ?? 0, display) });
  const resets = limit.resetsAt !== null ? t("limits.resets", { time: resetTime(limit.resetsAt, now) }) : "";
  return limit.resetsAt !== null && limit.resetsAt > now ? `${share}${separator}${separator === " · " ? resets : lowerFirst(resets)}` : share;
}

export type UsageTone = "fine" | "near" | "out";

export const USAGE_BARS = 4;

export const reportsUsage = (limit: EngineLimit | undefined): limit is EngineLimit => Boolean(limit && (limit.blocked || limit.usedPercent !== null));

export function usageTone(limit: Pick<EngineLimit, "usedPercent" | "blocked">): UsageTone {
  if (limit.blocked || (limit.usedPercent ?? 0) >= 100) return "out";
  return nearLimit(limit) ? "near" : "fine";
}

export function usageBars(limit: Pick<EngineLimit, "usedPercent" | "blocked">): number {
  const tone = usageTone(limit);
  if (tone !== "fine") return tone === "near" ? 1 : 0;
  const band = 100 - NEAR_LIMIT_PERCENT;
  const third = (100 - band) / 3;
  const left = 100 - (limit.usedPercent ?? 0);
  return left > band + 2 * third ? 4 : left > band + third ? 3 : 2;
}

export interface UsageRow {
  window: LimitWindowName;
  left: number;
  resetsAt: number | null;
  tone: UsageTone;
}

export function usageRow({ window, usedPercent, resetsAt }: LimitWindowUsage): UsageRow {
  const tone = usageTone({ usedPercent, blocked: false });
  return { window, left: tone === "out" ? 0 : Math.max(0, 100 - Math.round(usedPercent)), resetsAt, tone };
}

/** One row per window the engine reported, or the deciding window alone from a server that sends no list. A blocked
 * engine's deciding window is at its limit until the engine's own reset, which a refusal can name apart from usage. */
export function usageRows(limit: EngineLimit): UsageRow[] {
  const windows = limit.windows?.length ? limit.windows : reportsUsage(limit)
    ? [{ window: limit.window ?? "other", usedPercent: limit.usedPercent ?? 100, resetsAt: limit.resetsAt }] : [];
  const deciding = windows.some((entry) => entry.window === limit.window) ? limit.window : windows[0]?.window;
  return windows.map((entry) => limit.blocked && entry.window === deciding
    ? { window: entry.window, left: 0, resetsAt: limit.resetsAt, tone: "out" } : usageRow(entry));
}

export const rowShare = (row: Pick<UsageRow, "left">, display: UsageDisplay): number => (display === "left" ? row.left : 100 - row.left);

export function windowLabel(window: LimitWindowName): string {
  if (window === "5-hour") return t("planUsage.fiveHour");
  if (window === "weekly") return t("planUsage.weekly");
  if (window === "monthly") return t("planUsage.monthly");
  return t("usage.title");
}

export function limitResetWhen(schedule: Pick<LimitResetSchedule, "engine" | "repeat">): string {
  return t(schedule.repeat === "every_reset" ? "automations.when.everyLimitReset" : "automations.when.limitReset", { engine: engineName(schedule.engine) });
}
