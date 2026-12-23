import { describe, expect, it } from "vite-plus/test";

import { isErrorDump } from "../../packages/shared/failed-turn.ts";
import { rowFailureKind } from "../../packages/shared/failure-plan.ts";
import { isThisComputerNotReady } from "../../packages/shared/your-computer.ts";
import { serverWords } from "./headless/client.ts";
import { signedOutApps } from "./host/routine-auth.ts";
import { isLimitResume } from "./limit-resume.ts";
import { outwardInterrupted } from "./runtime/tree.ts";
import type { Assignment } from "./runtime/types.ts";

describe("texts saved while the app was called Takodachi", () => {
  it("a held turn's resume is still a resume", () => {
    expect(isLimitResume("[Takodachi: your previous turn here was cut off because Claude's usage limit was reached. The limit has reset. Carry on.]")).toBe(true);
  });

  it("work cut after it acted outside is still not run twice", () => {
    const cut = { outcome: "interrupted", outcomeDetail: "Interrupted by a Takodachi restart after it already sent an email (gmail_send); not resumed, so nothing is done twice." } as Assignment;
    expect(outwardInterrupted(cut)).toBe(true);
  });

  it.each(["turn interrupted: Takodachi restarted", "Interrupted by another Takodachi restart after resuming once; not resumed again."])("%s is still a restart, not an unknown failure", (name) => {
    expect(rowFailureKind({ name })).toBe("restart_interrupted");
  });

  it("an app a routine found signed out is still named", () => {
    const output = "Takodachi note: gmail is signed out (its sign-in expired or was revoked), so this call did not run.";
    expect(signedOutApps([{ at: 5, tool: { output } }], { threadId: "t", startedAt: 1, finishedAt: 9 })).toEqual(["gmail"]);
  });

  it("a computer that was not ready still gets its fix", () => {
    expect(isThisComputerNotReady("Takodachi can't use this computer yet: Accessibility required.")).toBe(true);
  });

  it.each(["You are Sage, a personal bot in Takodachi. Role: Planner.", "About you: you are Sage, a Takodachi bot. Takodachi is the app you live in."])("a bot's old instructions are still kept from going out: %s", (text) => {
    expect(isErrorDump(text)).toBe(true);
  });

  it("an older server's error still reads as its own words", () => {
    expect(serverWords('Takodachi API error (404): {"error":"no such bot"}')).toBe("no such bot");
  });
});
