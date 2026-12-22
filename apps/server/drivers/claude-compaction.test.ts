import { describe, expect, it } from "vite-plus/test";
import { cacheTtlSeconds, compactionSummary } from "./claude-compaction.ts";

describe("claude compaction", () => {
  it("reads the cache lifetime a call wrote", () => {
    expect(cacheTtlSeconds({ cache_creation: { ephemeral_1h_input_tokens: 40, ephemeral_5m_input_tokens: 3 } })).toBe(3600);
    expect(cacheTtlSeconds({ cache_creation: { ephemeral_1h_input_tokens: 0, ephemeral_5m_input_tokens: 3 } })).toBe(300);
    expect(cacheTtlSeconds({ cache_creation: { ephemeral_1h_input_tokens: 0, ephemeral_5m_input_tokens: 0 } })).toBeNull();
    expect(cacheTtlSeconds(undefined)).toBeNull();
  });

  it("keeps only the summary from the message the CLI continues from", () => {
    const message = [
      "This session is being continued from a previous conversation that ran out of context. The summary below covers the earlier portion of the conversation.",
      "",
      "Summary:",
      "1. Primary Request: build the export.",
      "<system-reminder>Called the Read tool</system-reminder>",
      "2. Pending: tests.",
      "",
      "If you need specific details from before compaction (like exact code snippets), read the full transcript at: /x.jsonl",
      "Continue the conversation from where it left off without asking the user any further questions.",
    ].join("\n");
    expect(compactionSummary(message)).toBe("1. Primary Request: build the export.\n\n2. Pending: tests.");
  });

  it("falls back to the text after the lead line when there is no Summary heading", () => {
    const message = "This session is being continued from a previous conversation.\nThe export is half done.\nContinue the conversation from where it left off.";
    expect(compactionSummary(message)).toBe("The export is half done.");
  });
});
