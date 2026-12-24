import { useEffect, useRef, useState } from "react";
import { activeLocale, t } from "@/lib/i18n";
import { formatCost } from "@/lib/usage-trace";
import { api } from "@/state/store";
import type { AllowanceReport, RoutineForecast, SpendCapInput } from "../../../../packages/shared/spend";
import type { RoutineSchedule } from "../../../../packages/shared/routines";
import type { RoutinePause } from "../../../../packages/shared/routines";
import { deviceHourCycle } from "@/lib/format-time";

export type { AllowanceReport, BatteryReport, BatteryRow, DailyUsageReport, DailyUsageSeries, RoutineForecast } from "../../../../packages/shared/spend";

export const fetchForecast = (routineId: string): Promise<RoutineForecast> => api(`/api/routines/${encodeURIComponent(routineId)}/forecast`);
export const saveCap = (input: SpendCapInput): Promise<unknown> => api("/api/usage/caps", { method: "PUT", body: JSON.stringify(input) });
export const setSaver = (on: boolean): Promise<AllowanceReport> => api("/api/usage/allowance/saver", { method: "POST", body: JSON.stringify({ on }) });

/** "Monday 12:00 AM" for a reset time, in the app's language. */
export function resetWhen(at: number): string {
  return new Date(at).toLocaleString(activeLocale(), { weekday: "long", hour: "numeric", minute: "2-digit", hourCycle: deviceHourCycle() });
}

export function sharePercent(share: number): string {
  return new Intl.NumberFormat(activeLocale(), { style: "percent", maximumFractionDigits: share > 0 && share < 0.01 ? 1 : 0 }).format(share);
}

/** Loads again whenever `version` changes; null until the first answer, and on a failure. */
export function useLoaded<T>(load: () => Promise<T>, version: unknown): T | null {
  return useLoadedState(load, version).value;
}

/** `useLoaded` that also says when the load failed, so a card can offer try again instead of checking forever */
export function useLoadedState<T>(load: () => Promise<T>, version: unknown): { value: T | null; failed: boolean; retry: () => void } {
  const [value, setValue] = useState<T | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const loader = useRef(load);
  useEffect(() => { loader.current = load; });
  useEffect(() => {
    let current = true;
    setFailed(false);
    void loader.current().then((next) => { if (current) setValue(next); }).catch(() => { if (current) { setValue(null); setFailed(true); } });
    return () => { current = false; };
  }, [version, attempt]);
  return { value, failed, retry: () => setAttempt((n) => n + 1) };
}

export function pauseLine(pause: RoutinePause): string {
  return pause.by === "cap"
    ? t("routines.paused.cap", { amount: formatCost(pause.capUsd) })
    : t("routines.paused.failures", { error: pause.error });
}

const LESS_OFTEN_MINUTES = [15, 30, 60, 120, 240, 480, 1440] as const;

/** The next slower step for an every-N-minutes schedule; null for one that is not, or already runs once a day. */
export function lessOften(schedule: RoutineSchedule): RoutineSchedule | null {
  if (schedule.type !== "interval") return null;
  const next = LESS_OFTEN_MINUTES.find((minutes) => minutes > schedule.everyMinutes);
  return next ? { ...schedule, everyMinutes: next } : null;
}

/** The one warning worth reading, with the numbers it rests on: a spike first, then a share, then a pace. */
export function forecastWarning(forecast: RoutineForecast): string | null {
  if (forecast.warnings.includes("spike")) return t("routines.cost.spike");
  if (forecast.warnings.includes("costly") && forecast.shareOfWeek !== null) return t("routines.cost.costlyShare", { percent: sharePercent(forecast.shareOfWeek) });
  if (forecast.warnings.includes("frequent")) return t("routines.cost.frequent");
  return null;
}
