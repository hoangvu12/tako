import { rmSync } from "node:fs";
import { beforeEach, expect, it } from "vite-plus/test";

import { DATA_DIR } from "../config.ts";
import type { ModelSelection } from "../contracts.ts";
import { closeMessageDb } from "../message-db.ts";
import { flushDeferredSaves } from "../save-batch.ts";
import { Store } from "../store.ts";
import { applyPendingWorkspaceRestore, commitPendingWorkspaceRestore, createWorkspaceBackup, stageWorkspaceBackup } from "../workspace-backup.ts";
import { createThreadResults } from "./thread-results.ts";

const sonnet: ModelSelection = { instanceId: "claude", model: "claude-sonnet-5" };
const PASSWORD = "correct horse battery staple";
const settled = async () => { for (let tick = 0; tick < 5; tick += 1) await new Promise((resolve) => setImmediate(resolve)); };

beforeEach(() => {
  closeMessageDb();
  rmSync(DATA_DIR, { recursive: true, force: true });
});

async function watch(store: Store, busy = { now: false }) {
  const delivered: Array<[string, string]> = [];
  const watcher = createThreadResults({ store, busy: () => busy.now, awaitsAnswerOrHandOff: () => false, workUnder: () => false,
    deliver: (_bot, _task, parentThreadId, outcome, accepted) => { delivered.push([parentThreadId, outcome.result]); accepted(); } });
  const bootedAt = Date.now();
  while (Date.now() === bootedAt) await new Promise((resolve) => setTimeout(resolve, 1));
  return { watcher, delivered, busy };
}

async function openedThread() {
  const store = new Store(() => sonnet);
  const bot = store.createBot({ name: "Fixer" });
  const task = store.createTask(bot.id, "Switch fix", false, undefined, { botId: bot.id, name: bot.name, threadId: bot.threadId, at: Date.now() })!;
  const watching = await watch(store);
  watching.watcher.opened(bot.id, task.threadId, { kind: "outside" });
  const exchange = async (asked: string, replied: string, carryOnPending = false) => {
    watching.busy.now = true;
    store.appendMessage(task.threadId, { role: "user", kind: "text", text: asked });
    await settled();
    watching.busy.now = carryOnPending;
    store.appendMessage(task.threadId, { role: "bot", kind: "text", text: replied, turnTerminal: true });
    await settled();
  };
  return { bot, task, exchange, delivered: watching.delivered };
}

async function restoreFromBackup() {
  flushDeferredSaves();
  closeMessageDb();
  const exported = await createWorkspaceBackup(DATA_DIR, { password: PASSWORD });
  const staged = await stageWorkspaceBackup(DATA_DIR, exported.path, { password: PASSWORD });
  commitPendingWorkspaceRestore(DATA_DIR, staged.id);
  applyPendingWorkspaceRestore(DATA_DIR);
  return new Store(() => sonnet);
}

it("hands a thread's first result to its parent after a restart that landed while a carry-on was pending", async () => {
  const { bot, exchange, delivered } = await openedThread();
  await exchange("Fix the switch.", "Done, the switch is updated.", true);
  expect(delivered).toEqual([]);

  const after = await watch(new Store(() => sonnet));
  await expect.poll(() => after.delivered).toEqual([[bot.threadId, "Done, the switch is updated."]]);
});

it("hands no result from before a backup to the parent after a restore, and hands over the restored thread's new work once", async () => {
  const { bot, task, exchange, delivered } = await openedThread();
  await exchange("Fix the switch.", "Done, the switch is updated.", true);
  expect(delivered).toEqual([]);

  const restored = await restoreFromBackup();
  expect(restored.taskByThread(bot.id, task.threadId)?.openedBy?.threadId).toBe(bot.threadId);
  expect(restored.messagesFor(task.threadId).at(-1)?.text).toBe("Done, the switch is updated.");
  const after = await watch(restored);
  await settled();
  expect(after.delivered).toEqual([]);

  after.busy.now = true;
  restored.appendMessage(task.threadId, { role: "user", kind: "text", text: "Now the backup." });
  await settled();
  after.busy.now = false;
  restored.appendMessage(task.threadId, { role: "bot", kind: "text", text: "Removed the backup.", turnTerminal: true });
  await expect.poll(() => after.delivered).toEqual([[bot.threadId, "Removed the backup."]]);
  await settled();
  expect(after.delivered).toHaveLength(1);
});

it("hands no later result from before a backup to the parent after a restore", async () => {
  const { bot, task, exchange, delivered } = await openedThread();
  await exchange("Fix the switch.", "one");
  expect(delivered).toEqual([[bot.threadId, "one"]]);
  await exchange("Now the backup.", "two", true);
  expect(delivered).toEqual([[bot.threadId, "one"]]);

  const restored = await restoreFromBackup();
  expect(restored.messagesFor(task.threadId).at(-1)?.text).toBe("two");
  const after = await watch(restored);
  await settled();
  expect(after.delivered).toEqual([]);
});
