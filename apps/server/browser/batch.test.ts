import { describe, expect, it, vi } from "vite-plus/test";

import { runSteps, type BatchStepOf, type StepRunner } from "./batch.ts";
import type { ToolResult } from "./shape.ts";

const textResult = (text: string): ToolResult => ({ content: [{ type: "text", text }] });

/** A runner whose steps answer with `answer`, given `limitMs`. */
function runner(answer: (step: BatchStepOf) => ToolResult, { limitMs = 60_000, checkpoint }: { limitMs?: number; checkpoint?: () => void } = {}): StepRunner<BatchStepOf> {
  return {
    deadline: Date.now() + limitMs, limitMs,
    parse: (step) => ({ ok: true, call: step }),
    execute: async (step) => answer(step),
    failure: () => null,
    pageAddress: async () => textResult("https://example.com/"),
    pageAfter: async () => null,
    ...(checkpoint ? { checkpoint } : {}),
  };
}

const texts = (result: ToolResult) => result.content.map((part) => (part.type === "text" ? part.text : `[${part.type}]`));

describe("a browser batch", () => {
  it("starts no step once its time is up", async () => {
    vi.useFakeTimers({ now: 1_000_000 });
    try {
      const run = runner(() => { vi.advanceTimersByTime(2_500); return textResult("ok"); }, { limitMs: 5_000 });
      const result = await runSteps(Array.from({ length: 5 }, () => ({ do: "wait_ms", ms: 10 })), run);
      expect(result.isError).toBe(true);
      expect(texts(result)).toEqual(["The batch reached its 5.0 s limit before step 3 of 5; it and the steps after it did not run.", "1. wait_ms: ok", "2. wait_ms: ok"]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("asks before each later step whether the call may still act", async () => {
    let ran = 0;
    let asked = 0;
    const run = runner(() => { ran++; return textResult("ok"); }, { checkpoint: () => { if (++asked === 2) throw new Error("the turn ended"); } });
    await expect(runSteps([{ do: "snapshot" }, { do: "snapshot" }, { do: "snapshot" }], run)).rejects.toThrow("the turn ended");
    expect(ran).toBe(2);
  });

  it("keeps the whole answer bounded however many steps run, and keeps pictures", async () => {
    const run = runner((step) => (step.do === "screenshot"
      ? { content: [{ type: "text", text: "shot" }, { type: "image", data: "AAAA", mimeType: "image/png" }] }
      : textResult("x".repeat(30_000))));
    const result = await runSteps([...Array.from({ length: 199 }, () => ({ do: "read" })), { do: "screenshot" }], run);
    const text = texts(result).join("");
    expect(text.length).toBeLessThan(64_000);
    expect(text).toMatch(/The answers of \d+ later steps \(\d+ to 200\) were left out/);
    expect(result.content.filter((part) => part.type === "image")).toHaveLength(1);
  });
});
