import { describe, expect, it } from "vite-plus/test";

import { createWaitWords } from "./wait-words.ts";

const words = () => {
  const held: [string, string][] = [];
  return { held, waits: createWaitWords({ language: () => undefined, held: (threadId, why) => held.push([threadId, why]), changed: () => {} }) };
};

describe("how a wait for memory reads", () => {
  it("names what runs and what is ahead, and that it starts by itself", () => {
    expect(words().waits.text("t", { first: true, running: 1, ahead: 2 }))
      .toBe("Waiting for memory on this cloud. Running now: 1. Ahead of this one: 2. It starts by itself when there's room.");
    expect(words().waits.text("t", { first: false, running: 1, ahead: 0 })).toBe("Still waiting for memory. Running now: 1. Ahead of this one: 0.");
  });

  it("records what runs and what is ahead", () => {
    const { waits, held } = words();
    waits.began("t", { running: 1, ahead: 3 });
    expect(held).toEqual([["t", "memory: 1 running, 3 ahead"]]);
  });
});

describe("how a held send reads", () => {
  it("says why", () => {
    expect(words().waits.queued("t", "capacity")).toBe("Queued. Starts when this bot has a free thread slot.");
    expect(words().waits.queued("t", undefined)).toBeUndefined();
  });
});
