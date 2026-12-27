import { snapshotArrays } from "../api";
import type { TraceDetail } from "../../../../../packages/shared/usage-trace";
import type { Read } from "./read";
import { useRead, type Shown } from "./use-read";

const runOf = (id: string, at?: number): Read<TraceDetail> => ({
  path: `/api/usage/traces/${encodeURIComponent(id)}${at ? `?at=${Math.round(at)}` : ""}`,
  due: { on: ["usage"] },
  answer: (body) => snapshotArrays(body as TraceDetail, "turns"),
  whileRunning: { isRunning: ({ root }) => root.running, askEveryMs: 1_000 },
});

export const useRun = (id: string, at?: number): Shown<TraceDetail> => useRead(runOf(id, at));
