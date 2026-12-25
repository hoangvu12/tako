import { expect, it } from "vite-plus/test";
import { chiefOfStaffSystemPrompt } from "./chief-of-staff.ts";
import { HANDOFF_BRIEF_RULE } from "./handoff-brief.ts";

it("the Chief's prompt carries the rule that a brief stands alone", () => {
  expect(chiefOfStaffSystemPrompt("chief", [], true)).toContain(HANDOFF_BRIEF_RULE);
});
