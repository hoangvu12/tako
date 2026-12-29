import { useState } from "react";
import type { SuggestionRow } from "./SuggestionList";

export function useLateRowsOnTop<Row extends SuggestionRow>(trigger: string | null, inTime: readonly Row[], maybeLate: readonly Row[]): Row[] {
  const [shown, setShown] = useState<{ trigger: string | null; late: Row[]; rows: readonly Row[] }>({ trigger, late: [], rows: maybeLate });
  const isShown = (row: Row) => [...shown.late, ...shown.rows].some((one) => one.id === row.id);
  const startsOver = shown.trigger !== trigger || inTime.length + shown.late.length + shown.rows.length === 0;
  const fresh = startsOver ? [] : maybeLate.filter((row) => !isShown(row)).map((row) => ({ ...row, isLate: true }));
  const next = startsOver ? { trigger, late: [], rows: maybeLate } : { ...shown, late: [...fresh, ...shown.late] };
  if (shown.trigger !== trigger || fresh.length > 0 || (startsOver && maybeLate.length > 0)) setShown(next);
  const isStillOffered = (row: Row) => !row.isRetry || maybeLate.some((one) => one.isRetry);
  return [...next.late.filter(isStillOffered), ...inTime, ...next.rows.filter(isStillOffered)];
}
