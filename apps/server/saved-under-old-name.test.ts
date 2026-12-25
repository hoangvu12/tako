import { describe, expect, it } from "vite-plus/test";

import { isErrorDump } from "../../packages/shared/failed-turn.ts";
import { rowFailureKind } from "../../packages/shared/failure-plan.ts";

describe("texts saved while the app was called Takodachi", () => {
  it.each(["turn interrupted: Takodachi restarted", "Interrupted by another Takodachi restart after resuming once; not resumed again."])("%s is still a restart, not an unknown failure", (name) => {
    expect(rowFailureKind({ name })).toBe("restart_interrupted");
  });

  it.each(["You are Sage, a personal bot in Takodachi. Role: Planner.", "About you: you are Sage, a Takodachi bot. Takodachi is the app you live in."])("a bot's old instructions are still kept from going out: %s", (text) => {
    expect(isErrorDump(text)).toBe(true);
  });
});
