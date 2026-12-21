import { expect, it } from "vite-plus/test";

import type { ModelSelection } from "../contracts.ts";
import { Store } from "../store.ts";
import { createThreadResults, type ThreadOutcome } from "./thread-results.ts";

const sonnet: ModelSelection = { instanceId: "claude", model: "claude-sonnet-5" };
const settled = () => new Promise((resolve) => setImmediate(resolve));

it("hands a thread's first result to its parent after a restart that landed while a carry-on was pending", async () => {
  const store = new Store(() => sonnet);
  const bot = store.createBot({ name: "Fixer" });
  const task = store.createTask(bot.id, "Switch fix", false, undefined, { botId: bot.id, name: bot.name, threadId: bot.threadId, at: Date.now() })!;
  const results = (carryOnPending: boolean) => {
    const delivered: Array<{ parentThreadId: string; outcome: ThreadOutcome }> = [];
    const watcher = createThreadResults({ store, busy: () => carryOnPending, awaitsAnswerOrHandOff: () => false, workUnder: () => false,
      deliver: (_bot, _task, parentThreadId, outcome, accepted) => { delivered.push({ parentThreadId, outcome }); accepted(); } });
    return { watcher, delivered };
  };

  const before = results(true);
  before.watcher.opened(bot.id, task.threadId, { kind: "outside" });
  store.appendMessage(task.threadId, { role: "user", kind: "text", text: "Fix the switch." });
  store.appendMessage(task.threadId, { role: "bot", kind: "text", text: "Done, the switch is updated.", turnTerminal: true });
  await settled();
  await settled();
  expect(before.delivered).toEqual([]);

  const after = results(false);
  await expect.poll(() => after.delivered.map(({ parentThreadId, outcome }) => [parentThreadId, outcome.result]))
    .toEqual([[bot.threadId, "Done, the switch is updated."]]);
});
