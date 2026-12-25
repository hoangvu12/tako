import { expect, it } from "vite-plus/test";

import { SameAnswers } from "./same-answers.ts";

function noted(tool: string): boolean {
  const answers = new SameAnswers();
  return Array.from({ length: 3 }, (_, n) => {
    answers.started("t", `call-${n}`, tool, '{"id":1}');
    return answers.completed("t", `call-${n}`, "the same answer");
  }).at(-1)!;
}

it("notes a lookup that keeps giving the same answer, and never a click, a key press or typing", () => {
  for (const tool of ["mcp__jira__get_issue_types", "mcp__seo__keyword_search", "mcp__ClickUp__get_task", "mcp__docs__search"]) expect(noted(tool), tool).toBe(true);
  for (const tool of ["mcp__desktop__click", "mcp__desktop__type", "mcp__desktop__press_key", "mcp__desktop__hotkey", "mcp__desktop__keypress", "mcp__desktop__keyboard_press", "mcp__desktop__double_click", "mcp__desktop__doubleClick", "mcp__desktop__typeText", "mcp__browser__agent_browser_click"]) expect(noted(tool), tool).toBe(false);
});
