import { useState } from "react";
import type { SuggestionRow } from "./SuggestionList";

export function useLateRowsOnTop<Row extends SuggestionRow>(trigger: string | null, rows: readonly Row[]): Row[] {
  const [shown, setShown] = useState({ trigger, rows });
  const startsOver = shown.trigger !== trigger || shown.rows.length === 0;
  const fresh = startsOver ? [] : rows.filter((row) => !shown.rows.some((one) => one.id === row.id)).map((row) => ({ ...row, isLate: true }));
  const next = startsOver ? rows : [...fresh.filter((row) => row.opensMore), ...fresh.filter((row) => !row.opensMore), ...shown.rows];
  if (shown.trigger !== trigger || fresh.length > 0 || (startsOver && rows.length > 0)) setShown({ trigger, rows: next });
  return next.flatMap((row) => {
    const now = rows.find((one) => one.id === row.id);
    return now ? [{ ...now, isLate: row.isLate }] : row.isRetry ? [] : [row];
  });
}
