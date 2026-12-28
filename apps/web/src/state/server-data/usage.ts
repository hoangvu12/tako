import { t } from "@/lib/i18n";
import type { DeviceName, MissingDevices } from "../../../../../packages/shared/device-link";
import type { BatteryReport, BatteryRow, DailyUsageReport, SpendCapInput } from "../../../../../packages/shared/spend";
import type { TraceDetail, TraceList } from "../../../../../packages/shared/usage-trace";
import { snapshotArrays } from "../api";
import { useChanges } from "./changes";
import type { Due, Read } from "./read";
import { useRead, type Shown } from "./use-read";

export type UsageGroupBy = "bot" | "model" | "day" | "engine" | "routine";
export interface UsageGroup {
  key: string;
  label: string;
  turns: number;
  input: number;
  output: number;
  cachedInput: number;
  costUsd: number | null;
}
interface UsageSummary extends MissingDevices {
  groupBy: UsageGroupBy;
  groups: UsageGroup[];
  total: UsageGroup;
  devices?: Array<DeviceName & { total: UsageGroup }>;
}
export interface UsageRange { from: string; to: string }

const DUE: Due = { on: ["usage"] };
const THE_LAST_DAYS_MOVE_ON_WITHOUT_EVENT_MS = 3_600_000;
const RUNS_ON_A_PAGE = 50;
const daysOf = ({ from, to }: UsageRange) => `from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`;

const BATTERY: Read<BatteryReport> = {
  path: "/api/usage/battery",
  due: { on: ["usage", "routine"], afterMs: THE_LAST_DAYS_MOVE_ON_WITHOUT_EVENT_MS },
  answer: (body) => snapshotArrays(body as BatteryReport, "rows"),
  fromSeveralDevices: "known first",
};

export const useBattery = (): Shown<BatteryReport> => useRead(BATTERY);

export const useDailyUsage = (days: number): Shown<DailyUsageReport> => useRead<DailyUsageReport>({
  path: `/api/usage/daily?days=${days}&tz=${new Date().getTimezoneOffset()}`,
  due: { ...DUE, afterMs: THE_LAST_DAYS_MOVE_ON_WITHOUT_EVENT_MS },
  answer: (body) => snapshotArrays(body as DailyUsageReport, "days", "series", "totals"),
  fromSeveralDevices: "known first",
});

export const useUsageBy = (range: UsageRange, groupBy: UsageGroupBy): Shown<UsageSummary> => useRead<UsageSummary>({
  path: `/api/usage?${daysOf(range)}&groupBy=${groupBy}`,
  due: DUE,
  answer: (body) => snapshotArrays(body as UsageSummary, "groups"),
  fromSeveralDevices: "known first",
});

export const useRuns = (range: UsageRange, offset: number): Shown<TraceList> => useRead<TraceList>({
  path: `/api/usage/traces?${daysOf(range)}&offset=${offset}&limit=${RUNS_ON_A_PAGE}`,
  due: DUE,
  answer: (body) => snapshotArrays(body as TraceList, "roots"),
  fromSeveralDevices: offset ? "all heard" : "known first",
});

export const useRun = (id: string, at?: number): Shown<TraceDetail> => useRead<TraceDetail>({
  path: `/api/usage/traces/${encodeURIComponent(id)}${at ? `?at=${Math.round(at)}` : ""}`,
  due: DUE,
  answer: (body) => snapshotArrays(body as TraceDetail, "turns"),
  whileRunning: { isRunning: ({ root }) => root.running, askEveryMs: 1_000 },
});

export function useCap({ kind, id }: Pick<BatteryRow, "kind" | "id">): { busy: boolean; error: string | undefined; save(usd: number | null): Promise<boolean> } {
  const { busy, failed, save } = useChanges(BATTERY, "usage", t("error.plain.generic"));
  const of = `${kind}:${id}`;
  const cap = (usd: number | null): SpendCapInput => ({ kind, id, usd });
  return {
    busy: busy(of),
    error: failed(of),
    save: (usd) => save({
      of, path: "/api/usage/caps", method: "PUT", body: cap(usd),
      applied: (report) => ({ ...report, rows: report.rows.map((row) => (row.kind === kind && row.id === id ? { ...row, capUsd: usd ?? undefined } : row)) }),
    }),
  };
}
