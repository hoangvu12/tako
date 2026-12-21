import type { WireMessage } from "../../packages/shared/wire.ts";

export type Compacted = NonNullable<WireMessage["compacted"]>;

export interface CompactionRowsDeps {
  shown(threadId: string): boolean;
  contextTokens(threadId: string): number | undefined;
  append(threadId: string, compacted: Compacted): string | undefined;
  patch(threadId: string, id: string, compacted: Compacted): void;
  running(threadId: string, id: string | undefined): void;
}

export function createCompactionRows(deps: CompactionRowsDeps) {
  const latest = new Map<string, { id: string; row: Compacted }>();

  const append = (threadId: string, row: Compacted) => {
    const id = deps.append(threadId, row);
    if (id) latest.set(threadId, { id, row });
    else latest.delete(threadId);
    if (id && row.state === "running") deps.running(threadId, id);
  };
  const patch = (threadId: string, change: Partial<Compacted>) => {
    const open = latest.get(threadId)!;
    const wasRunning = open.row.state === "running";
    open.row = { ...open.row, ...change };
    deps.patch(threadId, open.id, open.row);
    if (wasRunning && open.row.state !== "running") deps.running(threadId, undefined);
  };
  const sized = (sizes: { tokensBefore?: number; tokensAfter?: number }) => ({
    ...(sizes.tokensBefore !== undefined ? { tokensBefore: sizes.tokensBefore } : {}),
    ...(sizes.tokensAfter !== undefined ? { tokensAfter: sizes.tokensAfter } : {}),
  });

  return {
    started(threadId: string, tokensBefore?: number): void {
      if (!deps.shown(threadId)) return;
      if (latest.get(threadId)?.row.state === "running") {
        if (tokensBefore !== undefined) patch(threadId, { tokensBefore });
        return;
      }
      append(threadId, { state: "running", ...sized({ tokensBefore: tokensBefore ?? deps.contextTokens(threadId) }) });
    },

    ended(threadId: string, sizes: { tokensBefore?: number; tokensAfter?: number }): void {
      if (!deps.shown(threadId)) return;
      if (latest.get(threadId)?.row.state === "running") patch(threadId, { state: "done", ...sized(sizes) });
      else append(threadId, { state: "done", ...sized({ tokensBefore: deps.contextTokens(threadId), ...sized(sizes) }) });
    },

    done(threadId: string, row: { tokensBefore?: number; summary?: string }): void {
      if (!deps.shown(threadId)) return;
      append(threadId, { state: "done", ...sized({ tokensBefore: row.tokensBefore }), ...(row.summary ? { summary: row.summary } : {}) });
    },

    usage(threadId: string, contextTokens: number): void {
      const open = latest.get(threadId);
      if (open?.row.state === "done" && open.row.tokensAfter === undefined && contextTokens < (open.row.tokensBefore ?? Infinity)) patch(threadId, { tokensAfter: contextTokens });
    },

    summary(threadId: string, summary: string): void {
      if (latest.has(threadId) && deps.shown(threadId)) patch(threadId, { summary });
    },

    turnEnded(threadId: string): void {
      if (latest.get(threadId)?.row.state === "running") patch(threadId, { state: "stopped" });
      const row = latest.get(threadId)?.row;
      if (row?.state !== "done" || row.tokensAfter !== undefined) latest.delete(threadId);
    },
  };
}
