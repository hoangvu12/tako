import { describe, expect, it } from "vite-plus/test";

import { replayToolHistoryEnabled } from "./replay-settings.ts";

describe("replayToolHistoryEnabled", () => {
  const ON = { replayToolHistory: true };
  const NO_ENV: NodeJS.ProcessEnv = {};

  it("lets TAKO_REPLAY_TOOL_HISTORY win over the file, both ways", () => {
    expect(replayToolHistoryEnabled(undefined, { TAKO_REPLAY_TOOL_HISTORY: "1" })).toBe(true);
    expect(replayToolHistoryEnabled({ replayToolHistory: false }, { TAKO_REPLAY_TOOL_HISTORY: "1" })).toBe(true);
    expect(replayToolHistoryEnabled(ON, { TAKO_REPLAY_TOOL_HISTORY: "0" })).toBe(false);
    // anything else is not an answer: the file decides
    for (const value of ["", "true", "yes", "2"]) {
      expect(replayToolHistoryEnabled(ON, { TAKO_REPLAY_TOOL_HISTORY: value })).toBe(true);
      expect(replayToolHistoryEnabled(undefined, { TAKO_REPLAY_TOOL_HISTORY: value })).toBe(false);
    }
  });
});
