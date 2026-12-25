import { describe, expect, it } from "vite-plus/test";

import { clampAppend, commentaryChunks, formatCallDuration, FULL_ANSWER_IN_CHAT, liveCallRowText } from "./live-call.ts";

describe("commentaryChunks", () => {
  it("keeps a short answer as one append", () => {
    expect(commentaryChunks(["The tests pass.", "Two files changed."])).toEqual(["The tests pass. Two files changed."]);
  });

  it("stays within the per-append limit and points to the chat when it cuts", () => {
    const sentence = "This sentence is about seventy characters long, give or take a word. ";
    const utterances = Array.from({ length: 200 }, () => sentence.trim());
    const chunks = commentaryChunks(utterances);
    expect(chunks.length).toBe(3);
    for (const chunk of chunks) expect(new TextEncoder().encode(chunk).length).toBeLessThanOrEqual(500);
    expect(chunks.at(-1)?.endsWith(FULL_ANSWER_IN_CHAT)).toBe(true);
    expect(chunks.slice(0, -1).some((chunk) => chunk.includes(FULL_ANSWER_IN_CHAT))).toBe(false);
  });

  it("splits a single overlong utterance instead of dropping it", () => {
    const long = "word ".repeat(600).trim();
    const chunks = commentaryChunks([long]);
    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) expect(chunk.length).toBeLessThanOrEqual(500);
  });

  it("returns nothing for an empty answer", () => {
    expect(commentaryChunks(["", "  "])).toEqual([]);
  });

  it("keeps multilingual chunks inside a conservative 500-byte token bound", () => {
    const chunks = commentaryChunks(["😀漢字".repeat(400)]);
    expect(chunks.length).toBe(3);
    for (const chunk of chunks) expect(new TextEncoder().encode(chunk).length).toBeLessThanOrEqual(500);
    expect(chunks.at(-1)?.endsWith(FULL_ANSWER_IN_CHAT)).toBe(true);
  });
});

describe("clampAppend", () => {
  it("leaves short content alone and trims long content at a word", () => {
    expect(clampAppend("  hello   there ")).toBe("hello there");
    const clamped = clampAppend("alpha ".repeat(400));
    expect(new TextEncoder().encode(clamped).length).toBeLessThanOrEqual(500);
    expect(clamped.endsWith("…")).toBe(true);
  });

  it("bounds appends containing multibyte text without splitting a code point", () => {
    const clamped = clampAppend("😀漢字".repeat(100));
    expect(new TextEncoder().encode(clamped).length).toBeLessThanOrEqual(500);
    expect(clamped).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/);
    expect(clamped.endsWith("…")).toBe(true);
  });
});

describe("a call's length", () => {
  it("reads m:ss under an hour and h:mm:ss from an hour on", () => {
    expect(formatCallDuration(0)).toBe("0:00");
    expect(formatCallDuration(7)).toBe("0:07");
    expect(formatCallDuration(102)).toBe("1:42");
    expect(formatCallDuration(3_599)).toBe("59:59");
    expect(formatCallDuration(3_600)).toBe("1:00:00");
    expect(formatCallDuration(3_725)).toBe("1:02:05");
  });

  it("reads anything that is not a length as 0:00, and drops part-seconds", () => {
    expect(formatCallDuration(-5)).toBe("0:00");
    expect(formatCallDuration(Number.NaN)).toBe("0:00");
    expect(formatCallDuration(Number.POSITIVE_INFINITY)).toBe("0:00");
    expect(formatCallDuration(61.9)).toBe("1:01");
  });

  it("writes the call row's line for clients that do not know the row", () => {
    expect(liveCallRowText("Ada", 102)).toBe("Call with Ada · 1:42");
    expect(liveCallRowText("Ada", 3_725)).toBe("Call with Ada · 1:02:05");
  });
});
