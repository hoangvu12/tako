import { useEffect, useRef, useState } from "react";
import { savedHere } from "@/lib/saved";
import type { SavedName } from "@/lib/saved-names";

export function useKeptOrder<T>(rows: readonly T[], keyOf: (row: T) => string, startIn: readonly string[] = []): T[] {
  const { current: keys } = useRef<string[]>([]);
  if (rows.length && !keys.length) keys.push(...startIn);
  for (const row of rows) if (!keys.includes(keyOf(row))) keys.push(keyOf(row));
  return [...rows].sort((a, b) => keys.indexOf(keyOf(a)) - keys.indexOf(keyOf(b)));
}

function remembered(key: SavedName): unknown {
  try { return JSON.parse(savedHere().getItem(key) ?? "null"); } catch { return null; }
}

function remember(key: SavedName, value: unknown): void {
  try { savedHere().setItem(key, JSON.stringify(value)); } catch {}
}

function lastCount(key: SavedName): number | null {
  const count = remembered(key);
  return typeof count === "number" ? count : null;
}

export function useLastOrder(key: SavedName, now: readonly string[] | null): readonly string[] {
  const [last] = useState(() => { const order = remembered(key); return Array.isArray(order) ? order.map(String) : []; });
  const order = now && JSON.stringify(now);
  useEffect(() => { if (order) remember(key, JSON.parse(order)); }, [key, order]);
  return last;
}

interface List {
  known: boolean;
  rows: number;
  fixedRows?: number;
  asking: boolean;
  firstGuess?: number;
}

export function useHeldList(key: SavedName, { known, rows, fixedRows = 0, asking, firstGuess = 0 }: List): { shows: "list" | "checking" | "none"; places: number; roomBelow: number } {
  const [lastTime] = useState(() => lastCount(key));
  const hadToWait = useRef(false), started = useRef(false);
  const isWaiting = !known || asking;
  if (isWaiting) hadToWait.current = true;
  if (known && (rows || asking)) started.current = true;
  const shown = known && started.current ? fixedRows + rows : 0;
  useEffect(() => { if (!isWaiting) remember(key, shown); }, [key, isWaiting, shown]);
  if (!isWaiting && !shown) return { shows: "none", places: 0, roomBelow: 0 };
  const spare = hadToWait.current ? Math.max(0, (lastTime ?? firstGuess) - shown) : 0;
  return { shows: shown + spare ? "list" : "checking", places: isWaiting ? spare : 0, roomBelow: isWaiting ? 0 : spare };
}
