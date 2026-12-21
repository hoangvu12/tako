export const PI_COMPACT_TIMEOUT_MS = 10 * 60_000;

export type PiCompactionFrame = {
  type: string;
  aborted?: unknown;
  errorMessage?: unknown;
  result?: { tokensBefore?: unknown; estimatedTokensAfter?: unknown; summary?: unknown };
};

export type PiCompactionUpdate =
  | { type: "context.compaction"; phase: "started" }
  | { type: "context.compaction"; phase: "ended"; tokensBefore?: number; tokensAfter?: number }
  | { type: "context.compaction"; phase: "summary"; summary: string }
  | { type: "thread.token-usage.updated"; input: 0; output: 0; contextTokens: number };

export function piCompactionConfirmed(frame: PiCompactionFrame): boolean {
  return frame.type.endsWith("_end") && !frame.aborted && !frame.errorMessage;
}

/** What a Pi compaction frame (pi-coding-agent 1.5.2's CompactionResult) changes in the chat: an aborted or failed end changes nothing. */
export function piCompactionUpdates(frame: PiCompactionFrame): PiCompactionUpdate[] {
  if (frame.type.endsWith("_start")) return [{ type: "context.compaction", phase: "started" }];
  if (!piCompactionConfirmed(frame)) return [];
  const { tokensBefore, estimatedTokensAfter, summary } = frame.result ?? {};
  const after = typeof estimatedTokensAfter === "number" ? estimatedTokensAfter : undefined;
  return [
    { type: "context.compaction", phase: "ended", ...(typeof tokensBefore === "number" ? { tokensBefore } : {}), ...(after !== undefined ? { tokensAfter: after } : {}) },
    ...(after !== undefined ? [{ type: "thread.token-usage.updated" as const, input: 0 as const, output: 0 as const, contextTokens: after }] : []),
    ...(typeof summary === "string" && summary.trim() ? [{ type: "context.compaction" as const, phase: "summary" as const, summary: summary.trim() }] : []),
  ];
}

export async function compactPiSession(rpc: { send(command: Record<string, unknown>): void; awaitResponse(command: string, timeoutMs: number): Promise<unknown> }, focus: string): Promise<PiCompactionFrame["result"]> {
  const response = rpc.awaitResponse("compact", PI_COMPACT_TIMEOUT_MS);
  rpc.send({ type: "compact", ...(focus ? { customInstructions: focus } : {}) });
  try {
    return (await response ?? {}) as PiCompactionFrame["result"];
  } catch (error) {
    rpc.send({ type: "abort" });
    throw error;
  }
}
