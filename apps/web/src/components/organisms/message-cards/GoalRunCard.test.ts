import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vite-plus/test";

import type { GroupGoalRunCardData } from "../../../../../../packages/shared/group-goal-run";
import type { Message } from "@/state/store";
import { GoalRunCard } from "./GoalRunCard";

function message(status: GroupGoalRunCardData["status"], detail?: string): Message {
  return {
    id: "goal-run-card",
    role: "bot",
    kind: "goal.run",
    at: 1,
    goalRun: {
      runId: "run-1",
      goal: "Write and polish the launch announcement",
      status,
      coordinatorBotId: "bot-1",
      coordinatorName: "Sprout",
      turnCount: status === "working" ? 2 : 5,
      maxTurns: 12,
      detail,
      startedAt: 1,
    },
  };
}

describe("GoalRunCard", () => {
  it("shows live goal progress without expanding into a run log", () => {
    const markup = renderToStaticMarkup(createElement(GoalRunCard, {
      message: message("working", "Luna is reviewing the second draft."),
    }));

    expect(markup).toContain("Write and polish the launch announcement");
    expect(markup).toContain("Working");
    expect(markup).toContain("Luna is reviewing the second draft.");
    expect(markup).toContain("Sprout · Step 3 of 12");
    expect(markup).toContain('aria-label="Goal: Working"');
  });

  it.each([
    ["completed", "Completed"],
    ["needs-input", "Needs your input"],
    ["blocked", "Blocked"],
    ["limit-reached", "Turn limit reached"],
    ["stopped", "Stopped"],
    ["failed", "Failed"],
  ] as const)("renders the %s terminal status", (status, label) => {
    const markup = renderToStaticMarkup(createElement(GoalRunCard, { message: message(status) }));
    expect(markup).toContain(label);
    expect(markup).toContain("Sprout · 5 turns");
  });

  it("shows a one-on-one run as the bot's own work, with Stop only while it works", () => {
    const working = renderToStaticMarkup(createElement(GoalRunCard, { message: message("working"), onStop: () => {} }));
    expect(working).toContain("Sprout · Step 3 of 12");
    expect(working).toMatch(/<button[^>]*>(?:<[^>]+>)*Stop</);
    const done = renderToStaticMarkup(createElement(GoalRunCard, { message: message("completed"), onStop: () => {} }));
    expect(done).toContain("Sprout · 5 turns");
    expect(done).not.toContain("<button");
    expect(renderToStaticMarkup(createElement(GoalRunCard, { message: message("working") }))).not.toContain("<button");
  });
});
