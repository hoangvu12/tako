import { describe, expect, it } from "vite-plus/test";

import { createBlockedSteps } from "./blocked-steps.ts";

const push = { step: "git push", held: "It would publish the code.", rule: { stoppedBy: "second-ai" as const } };

const nova = { botId: "nova", threadId: "t1" };

describe("a step Tako blocked", () => {
  it("goes to the person once, and only after the bot asked for that very step", () => {
    const blocks = createBlockedSteps();
    const id = blocks.add("nova", push);
    expect(blocks.takeAsked(nova, push.step)).toBeUndefined();
    expect(blocks.askThePerson(nova, id)).toBe(true);
    expect(blocks.takeAsked(nova, "git push --force")).toBeUndefined();
    expect(blocks.takeAsked(nova, push.step)).toEqual(push);
    expect(blocks.takeAsked(nova, push.step)).toBeUndefined();
  });

  it("cannot be asked about by an id nobody gave or by another bot", () => {
    const blocks = createBlockedSteps();
    const id = blocks.add("nova", push);
    expect(blocks.askThePerson(nova, "made-up")).toBe(false);
    expect(blocks.askThePerson({ botId: "quill", threadId: "t1" }, id)).toBe(false);
    expect(blocks.askThePerson(nova, id)).toBe(true);
  });

  it("goes to the person only in the chat the bot asked in, whatever another chat of the bot does", () => {
    const blocks = createBlockedSteps(), elsewhere = { ...nova, threadId: "t2" };
    const id = blocks.add("nova", push);
    blocks.add("nova", push);
    expect(blocks.askThePerson(nova, id)).toBe(true);
    expect(blocks.takeAsked(elsewhere, push.step)).toBeUndefined();
    expect(blocks.takeAsked(nova, push.step)).toEqual(push);
  });
});
