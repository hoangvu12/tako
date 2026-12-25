import { describe, expect, it } from "vite-plus/test";

import { createTrackedTasks, type LedgerContext, trackedTask, updateTrackedTasks } from "./tracked-tasks.ts";

const ledger = (botId: string): LedgerContext => ({ botId, prefixFrom: "Nova", editor: "thread:chat", threadId: "chat", latestRequest: "m-ask", mayOwn: () => false });

describe("what a bot's task list refuses", () => {
  it("names a link or message id too long to move with the bot", () => {
    expect(createTrackedTasks(ledger("bot-long"), [{ title: "Read", links: [{ pr_url: `https://example.com/${"a".repeat(4_000)}` }], messages: ["m".repeat(201)] }]))
      .toEqual({ ok: false, errors: ["tasks[0].messages[0] must be at most 200 characters", "tasks[0].links[0] must be at most 4000 characters"] });
  });
});
