import { describe, expect, it } from "vite-plus/test";
import { compactPiSession, piCompactionUpdates } from "./pi-compaction.ts";

describe("pi compaction", () => {
  it("reports a finished compaction with its sizes, the new context and the summary", () => {
    expect(piCompactionUpdates({ type: "compaction_end", result: { tokensBefore: 180_000, estimatedTokensAfter: 22_000, summary: " Kept the export plan. " } })).toEqual([
      { type: "context.compaction", phase: "ended", tokensBefore: 180_000, tokensAfter: 22_000 },
      { type: "thread.token-usage.updated", input: 0, output: 0, contextTokens: 22_000 },
      { type: "context.compaction", phase: "summary", summary: "Kept the export plan." },
    ]);
  });

  it("reports nothing for a compaction that was aborted or failed", () => {
    expect(piCompactionUpdates({ type: "auto_compaction_end", aborted: true, result: { tokensBefore: 180_000 } })).toEqual([]);
    expect(piCompactionUpdates({ type: "compaction_end", errorMessage: "summary model refused" })).toEqual([]);
  });

  it("aborts the compaction it asked for when no answer comes", async () => {
    const sent: unknown[] = [];
    const rpc = { send: (command: Record<string, unknown>) => { sent.push(command); }, awaitResponse: () => Promise.reject(new Error("pi compact timed out")) };
    await expect(compactPiSession(rpc, "the export path")).rejects.toThrow("timed out");
    expect(sent).toEqual([{ type: "compact", customInstructions: "the export path" }, { type: "abort" }]);
  });
});
