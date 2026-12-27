import { t } from "@/lib/i18n";
import type { RoutineForecast, SpendCapInput } from "../../../../../packages/shared/spend";
import { snapshotArrays } from "../api";
import { useChanges } from "./changes";
import type { Read } from "./read";
import { useRead, type Shown } from "./use-read";

const costOf = (routineId: string): Read<RoutineForecast> => ({
  path: `/api/routines/${encodeURIComponent(routineId)}/forecast`,
  due: { on: ["usage", "routine"] },
  answer: (body) => snapshotArrays(body as RoutineForecast, "warnings"),
});

export const useRoutineCost = (routineId: string | undefined): Shown<RoutineForecast> => useRead(routineId === undefined ? null : costOf(routineId));

export function useWeeklyCap(routineId: string): { error: string | undefined; save(usd: number | null): Promise<boolean> } {
  const { failed, save } = useChanges(costOf(routineId), "usage", t("error.plain.generic"));
  const cap = (usd: number | null): SpendCapInput => ({ kind: "routine", id: routineId, usd });
  return {
    error: failed("cap"),
    save: (usd) => save({ of: "cap", path: "/api/usage/caps", method: "PUT", body: cap(usd), undoable: true, applied: (cost) => ({ ...cost, capUsd: usd ?? undefined }) }),
  };
}
