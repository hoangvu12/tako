import { expect, it } from "vite-plus/test";
import { HEAVY_WORK_PROMPT, workHabitsPrompt } from "./reply-habits.ts";

it("acks tool work in the same step as the first call unless quick updates are on", () => {
  expect(workHabitsPrompt(false)).toContain("sent in the same step as your first tool call");
  expect(workHabitsPrompt(true)).not.toContain("sent in the same step as your first tool call");
});

it("leaves the routing rule out of a thread's own prompt", () => {
  expect(workHabitsPrompt(false, true)).not.toContain(HEAVY_WORK_PROMPT);
  expect(workHabitsPrompt(false, false)).toContain(HEAVY_WORK_PROMPT);
});
