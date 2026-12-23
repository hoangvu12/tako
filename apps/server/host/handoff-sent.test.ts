import { describe, expect, it } from "vite-plus/test";

import { awayStart, sentRow } from "./handoff-sent.ts";

const sender = { id: "chief", name: "Chief", color: "blue" };
const recipient = { id: "buyer", name: "Buyer Research", color: "green" };

describe("sentRow", () => {
  it("keeps the whole brief, lines and all, for the exchange the chat opens", () => {
    const brief = "What do you do?\nGive me a short answer, then three examples of work you have done.";
    expect(sentRow({ sender, recipient, threadId: "t", brief }).handoff?.text).toBe(brief);
    expect(sentRow({ sender, recipient, threadId: "t", brief: "x".repeat(3_000) }).handoff?.text).toHaveLength(2_000);
  });
});

describe("awayStart", () => {
  it("says what the other device found in the teammate's thread, and claims nothing when it did not say", () => {
    expect(awayStart("Scout", "idle")).toBe("Scout starts it there now");
    expect(awayStart("Scout", "busy")).toBe("Scout's thread there has work going: if it is still busy when this arrives, this does not start and you hear back why");
    expect(awayStart("Scout", "full")).toBe("it runs there as Scout once Scout is free of its other work there");
    expect(awayStart("Scout", undefined)).toBe("it runs there as Scout");
  });
});
