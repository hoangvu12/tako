import { useEffect, useRef } from "react";

export function useSteadyRows<T>(rows: readonly T[], idOf: (row: T) => string, staying: ReadonlySet<string>): T[] {
  const last = useRef<readonly T[]>([]);
  const fresh = new Map(rows.map((row) => [idOf(row), row]));
  const known = last.current.flatMap((row) => {
    const now = fresh.get(idOf(row)) ?? (staying.has(idOf(row)) ? row : undefined);
    fresh.delete(idOf(row));
    return now ? [now] : [];
  });
  const shown = [...known, ...fresh.values()];
  useEffect(() => { last.current = shown; });
  return shown;
}
