interface CompactingTurn { compactedTo?: number }

/** After compacting, codex 0.179.0 counts the new history itself and reports only `totalTokens`, before the compaction item
 * completes. A context that ran full comes in the same shape with a meaningless count, so only a compaction reads it. */
export function noteCompactedSize(last: { inputTokens?: number; totalTokens?: number } | undefined, turn: CompactingTurn | undefined): void {
  if (turn && last && !last.inputTokens) turn.compactedTo = last.totalTokens || undefined;
}

export function compactedSize(phase: "started" | "ended", turn: CompactingTurn | undefined): { tokensAfter?: number } {
  if (turn && phase === "started") turn.compactedTo = undefined;
  return phase === "ended" && turn?.compactedTo ? { tokensAfter: turn.compactedTo } : {};
}
