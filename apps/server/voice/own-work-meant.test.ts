import { describe, expect, it } from "vite-plus/test";

import { createOwnWorkMeant, type WorkAround } from "./own-work-meant.ts";

const around: WorkAround = { otherBotNames: () => ["Rigel"], knowsOtherComputers: () => true, chatsAtWork: () => ["t1"] };
const meant = (more: Partial<WorkAround>, ...said: string[]) => createOwnWorkMeant({ ...around, ...more })("b1", "t1", [...said, "stop"].map((text) => ({ who: "person", text })));

describe("whose work a bare stop on a call means", () => {
  it("is the bot's own when nothing else runs and nobody else was named", () => {
    expect(meant({}, "compare the laptops")).toBe(true);
  });

  it.each<[string, Partial<WorkAround>, string]>([
    ["another chat works", { chatsAtWork: () => ["t1", "t2"] }, "compare the laptops"],
    ["what other computers do is not known", { knowsOtherComputers: () => false }, "compare the laptops"],
    ["another bot was named before", {}, "is rigel still on the mail"],
  ])("is not sure when %s", (_when, more, before) => {
    expect(meant(more, before)).toBe(false);
  });
});
