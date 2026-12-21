import { rmSync } from "node:fs";
import { beforeEach, expect, it } from "vite-plus/test";

import { DATA_DIR } from "../config.ts";
import type { ModelSelection } from "../contracts.ts";
import { closeMessageDb } from "../message-db.ts";
import { flushDeferredSaves } from "../save-batch.ts";
import { Store } from "../store.ts";
import { applyPendingWorkspaceRestore, commitPendingWorkspaceRestore, createWorkspaceBackup, stageWorkspaceBackup } from "../workspace-backup.ts";
import { createThreadResults, type ThreadOutcome } from "./thread-results.ts";

const sonnet: ModelSelection = { instanceId: "claude", model: "claude-sonnet-5" };
const PASSWORD = "correct horse battery staple";
const settled = () => new Promise((resolve) => setImmediate(resolve));

beforeEach(() => {
  closeMessageDb();
  rmSync(DATA_DIR, { recursive: true, force: true });
});

function watch(store: Store, carryOnPending: boolean) {
  const delivered: Array<{ parentThreadId: string; outcome: ThreadOutcome }> = [];
  const watcher = createThreadResults({ store, busy: () => carryOnPending, awaitsAnswerOrHandOff: () => false, workUnder: () => false,
    deliver: (_bot, _task, parentThreadId, outcome, accepted) => { delivered.push({ parentThreadId, outcome }); accepted(); } });
  return { watcher, delivered };
}

async function replyHeldByCarryOn() {
  const store = new Store(() => sonnet);
  const bot = store.createBot({ name: "Fixer" });
  const task = store.createTask(bot.id, "Switch fix", false, undefined, { botId: bot.id, name: bot.name, threadId: bot.threadId, at: Date.now() })!;
  const before = watch(store, true);
  before.watcher.opened(bot.id, task.threadId, { kind: "outside" });
  store.appendMessage(task.threadId, { role: "user", kind: "text", text: "Fix the switch." });
  store.appendMessage(task.threadId, { role: "bot", kind: "text", text: "Done, the switch is updated.", turnTerminal: true });
  await settled();
  await settled();
  expect(before.delivered).toEqual([]);
  return { bot, task };
}

it("hands a thread's first result to its parent after a restart that landed while a carry-on was pending", async () => {
  const { bot } = await replyHeldByCarryOn();

  const after = watch(new Store(() => sonnet), false);
  await expect.poll(() => after.delivered.map(({ parentThreadId, outcome }) => [parentThreadId, outcome.result]))
    .toEqual([[bot.threadId, "Done, the switch is updated."]]);
});

it("hands no result to the parent from a restored workspace, whose pending delegations do not resume", async () => {
  const { bot, task } = await replyHeldByCarryOn();
  flushDeferredSaves();
  closeMessageDb();
  const exported = await createWorkspaceBackup(DATA_DIR, { password: PASSWORD });
  const staged = await stageWorkspaceBackup(DATA_DIR, exported.path, { password: PASSWORD });
  commitPendingWorkspaceRestore(DATA_DIR, staged.id);
  applyPendingWorkspaceRestore(DATA_DIR);

  const restored = new Store(() => sonnet);
  expect(restored.taskByThread(bot.id, task.threadId)?.openedBy?.threadId).toBe(bot.threadId);
  expect(restored.messagesFor(task.threadId).at(-1)?.text).toBe("Done, the switch is updated.");
  const after = watch(restored, false);
  for (let tick = 0; tick < 5; tick += 1) await settled();
  expect(after.delivered).toEqual([]);
});
