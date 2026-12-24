import { expect, it } from "vite-plus/test";

import type { DailyUsageReport } from "../../../packages/shared/spend.ts";
import type { TraceList } from "../../../packages/shared/usage-trace.ts";
import { mergeDaily, mergeTraces } from "./merge.ts";

const report = (days: string[], botId: string, values: number[]): DailyUsageReport => {
  const total = values.reduce((sum, value) => sum + value, 0);
  return { days, basis: "tokens", total, totals: values, series: [{ key: `bot:${botId}`, botId, name: botId, values, total }] };
};

it("puts what a device said yesterday on yesterday's days", () => {
  const { series, totals, total } = mergeDaily([
    { device: { id: "desk", name: "desk" }, answer: report(["2026-12-22", "2026-12-23", "2026-12-24"], "atlas", [1, 1, 1]) },
    { device: { id: "laptop", name: "laptop" }, answer: report(["2026-12-21", "2026-12-22", "2026-12-23"], "juniper", [100, 20, 30]), partFrom: 1 },
  ]);
  expect(series.map(({ botId, values }) => [botId, values])).toEqual([["juniper", [20, 30, 0]], ["atlas", [1, 1, 1]]]);
  expect([totals, total]).toEqual([[21, 31, 1], 53]);
});

it.each([
  ["a device that answers now has more", undefined, 1],
  ["a silent one had more, which cannot be read", 1, undefined],
])("offers more runs only where they can be read: %s", (_what, partFrom, next) => {
  const totals = { durationMs: 0, costUsd: null, tokens: 0, input: 0, cachedInput: 0, output: 0, steps: 0, tools: 0, errors: 0 };
  const list = (roots: Array<{ id: string }>, more?: number) => ({ from: "", to: "", totals, roots, next: more }) as unknown as TraceList;
  const merged = mergeTraces([
    { device: { id: "desk", name: "desk" }, answer: list([]) },
    { device: { id: "laptop", name: "laptop" }, answer: list([{ id: "run" }], 1), partFrom },
  ], { offset: 0, limit: 1 });
  expect([merged.roots.length, merged.next]).toEqual([1, next]);
});
