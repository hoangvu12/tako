import { lowerFirst } from "./lower-first";
import { useEffect, useState } from "react";

import { AFTER_RESET_MS, NEAR_LIMIT_PERCENT, nearLimit, type EngineLimit, type EngineLimitsReport, type LimitResetSchedule, type LimitWindowName, type LimitWindowUsage } from "../../../../packages/shared/limit-reset";
import { t } from "@/lib/i18n";
import type { Routine } from "@/lib/routines";
import { unlessRefused } from "@/lib/admin-scope";
import { shownShare, type UsageDisplay } from "@/lib/usage-display";
import { THIS_DEVICE } from "@/lib/device-facts";
import { apiOf } from "@/lib/device-api";
import { useOtherDevice } from "@/lib/other-device";
import { listenLiveFrames } from "@/lib/live-events";
import type { RuntimeEvent } from "../../../../packages/shared/runtime-events";

export { AFTER_RESET_MS, nearLimit, NEAR_LIMIT_PERCENT, isLimitResetSchedule, type EngineLimit, type LimitResetSchedule } from "../../../../packages/shared/limit-reset";

const POLL_MS = 60_000;
const names = new Map<string, string>();
interface DeviceLimits {
  report: EngineLimitsReport | null;
  loading: Promise<void> | null;
  timer: ReturnType<typeof setInterval> | null;
  listeners: Set<(next: EngineLimitsReport) => void>;
}
const byDevice = new Map<string, DeviceLimits>();
let unlisten: (() => void) | null = null;

function limitsOf(deviceId: string): DeviceLimits {
  let limits = byDevice.get(deviceId);
  if (!limits) byDevice.set(deviceId, limits = { report: null, loading: null, timer: null, listeners: new Set() });
  return limits;
}
const shownDevices = () => [...byDevice].filter(([, limits]) => limits.listeners.size > 0).map(([deviceId]) => deviceId);

export function engineName(engine: string): string {
  return names.get(engine) ?? (engine.charAt(0).toUpperCase() + engine.slice(1));
}

// a server that sends an engine's id as its name ("opencodeGo") reads as the product's own name
const KNOWN: Record<string, string> = { opencodeGo: "OpenCode Go", opencode: "OpenCode" };
function displayName(engine: string, name: string | undefined): string {
  return KNOWN[engine] && (!name || name === engine) ? KNOWN[engine] : name || engine;
}

/** A server that predates limit resets answers without engines: that reads as none. */
export function rememberLimits(next: Partial<EngineLimitsReport> | null | undefined, deviceId = THIS_DEVICE): void {
  const limits = limitsOf(deviceId);
  const report = { checkedAt: next?.checkedAt ?? 0, engines: Array.isArray(next?.engines) ? next.engines : [] };
  limits.report = report;
  for (const limit of report.engines) { limit.name = displayName(limit.engine, limit.name); names.set(limit.engine, limit.name); }
  for (const listener of limits.listeners) listener(report);
}

function readLimits(deviceId: string, request: () => Promise<EngineLimitsReport>): Promise<void> {
  return unlessRefused("/api/limit-resets", request, null)
    .then((next) => { if (next) rememberLimits(next, deviceId); }, () => undefined);
}

export function loadLimits(refresh = false, deviceId = THIS_DEVICE): Promise<void> {
  const request = apiOf(deviceId);
  if (refresh) return readLimits(deviceId, () => request<EngineLimitsReport>("/api/limit-resets?refresh=1"));
  const limits = limitsOf(deviceId);
  limits.loading ??= readLimits(deviceId, () => request<EngineLimitsReport>("/api/limit-resets", { background: true })).finally(() => { limits.loading = null; });
  return limits.loading;
}

export function noteTurnForLimits(event: Pick<RuntimeEvent, "type" | "providerInstanceId"> & { ok?: boolean; limit?: string; limitResetsAt?: number }): void {
  const refused = event.type === "runtime.error" && (event.limit !== undefined || event.limitResetsAt !== undefined);
  for (const deviceId of new Set([THIS_DEVICE, ...shownDevices()])) {
    const blockedEngineWorked = event.type === "turn.completed" && event.ok === true &&
      limitsOf(deviceId).report?.engines.some((limit) => limit.blocked && limit.engine === event.providerInstanceId);
    if (refused || blockedEngineWorked) void loadLimits(true, deviceId);
  }
}

export function useEngineLimits(): EngineLimit[] {
  const deviceId = useOtherDevice()?.id ?? THIS_DEVICE;
  const [engines, setEngines] = useState<EngineLimit[]>(() => limitsOf(deviceId).report?.engines ?? []);
  useEffect(() => {
    const limits = limitsOf(deviceId);
    const listener = (next: EngineLimitsReport) => setEngines(next.engines);
    limits.listeners.add(listener);
    setEngines(limits.report?.engines ?? []);
    void loadLimits(false, deviceId);
    limits.timer ??= setInterval(() => void loadLimits(false, deviceId), POLL_MS);
    unlisten ??= listenLiveFrames({ onFrame: (frame) => { if (frame.kind === "runtime") noteTurnForLimits(frame.event); } });
    return () => {
      limits.listeners.delete(listener);
      if (!limits.listeners.size && limits.timer) { clearInterval(limits.timer); limits.timer = null; }
      if (!shownDevices().length && unlisten) { unlisten(); unlisten = null; }
    };
  }, [deviceId]);
  return engines;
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

export const nearLimitEngines = (engines: readonly EngineLimit[]) => engines.filter(nearLimit);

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

export interface ResetMarker { engine: string; name: string; at: number }

/** The calendar's markers: each engine's next known reset inside the range. */
export function resetMarkers(engines: readonly EngineLimit[], from: number, to: number, now = Date.now()): ResetMarker[] {
  return engines.flatMap((limit) => limit.resetsAt !== null && limit.resetsAt >= Math.max(from, now) && limit.resetsAt < to
    ? [{ engine: limit.engine, name: limit.name, at: limit.resetsAt }] : []);
}

/** Schedules whose next run comes before `engine`'s reset, on a bot that works on that engine: "Move to after reset". */
export function dueBeforeReset(routines: readonly Routine[], botEngine: (botId: string) => string | undefined, limit: EngineLimit, now = Date.now()): Routine[] {
  if (limit.resetsAt === null || limit.resetsAt <= now) return [];
  return routines.filter((routine) => routine.enabled && routine.schedule.type !== "limit_reset" && routine.nextRunAt !== null &&
    routine.nextRunAt < limit.resetsAt! + AFTER_RESET_MS && botEngine(routine.botId) === limit.engine);
}

export function limitResetWhen(schedule: Pick<LimitResetSchedule, "engine" | "repeat">): string {
  return t(schedule.repeat === "every_reset" ? "automations.when.everyLimitReset" : "automations.when.limitReset", { engine: engineName(schedule.engine) });
}
