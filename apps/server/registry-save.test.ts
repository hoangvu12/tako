import { rmSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { RegistrySaveError } from "./registry-save.ts";
import { flushDeferredSaves } from "./save-batch.ts";
import { DATA_DIR } from "./config.ts";
import type { ModelSelection } from "./contracts.ts";
import { Store, type BotRecord } from "./store.ts";

const selection = (): ModelSelection => ({ instanceId: "claude", model: "claude-sonnet-5" });
const locked = () => Object.assign(new Error("EPERM: operation not permitted, rename 'bots.json.tmp' -> 'bots.json'"), { code: "EPERM" });

function failNextSave(store: Store, error: Error = locked()) {
  return vi.spyOn(store as unknown as { saveBots(bots?: BotRecord[]): void }, "saveBots")
    .mockImplementationOnce(() => { throw error; });
}

function storeWithTwoThreads() {
  const store = new Store(selection);
  const bot = store.createBot();
  const first = store.activeTask(bot.id)!;
  store.setResumeCursor(bot.id, "claude", "session-one");
  store.patchTask(bot.id, first.threadId, { pinnedMessageId: "pin-one" });
  const second = store.createTask(bot.id)!;
  store.setResumeCursor(bot.id, "claude", "session-two");
  const changes = vi.fn();
  store.onChange(changes);
  return { store, bot, first, second, changes };
}

describe("bots.json save failures", () => {
  beforeEach(() => {
    rmSync(DATA_DIR, { recursive: true, force: true });
  });

  it("keeps the selected thread, its session and its pin when a switch cannot be saved", () => {
    const { store, bot, first, second, changes } = storeWithTwoThreads();
    failNextSave(store);

    expect(() => store.switchTask(bot.id, first.threadId))
      .toThrow("Couldn't save the thread switch: another program is holding Takodachi's bots.json, or its folder is read-only.");
    expect(bot).toMatchObject({ threadId: second.threadId, resumeCursors: { claude: "session-two" } });
    expect(bot.pinnedMessageId).toBeUndefined();
    expect(changes).not.toHaveBeenCalled();
    expect(new Store(selection).bot(bot.id)?.threadId).toBe(second.threadId);

    store.switchTask(bot.id, first.threadId);
    expect(bot).toMatchObject({ threadId: first.threadId, resumeCursors: { claude: "session-one" }, pinnedMessageId: "pin-one" });
    expect(changes).toHaveBeenCalledWith({ type: "bot", botId: bot.id });
    expect(new Store(selection).bot(bot.id)?.threadId).toBe(first.threadId);
  });

  it("does not open a new thread that was never saved", () => {
    const { store, bot, second, changes } = storeWithTwoThreads();
    const tasks = bot.tasks;
    failNextSave(store);

    expect(() => store.createTask(bot.id, "Never saved")).toThrow(RegistrySaveError);
    expect(bot.tasks).toBe(tasks);
    expect(store.tasks(bot.id).map((task) => task.title)).not.toContain("Never saved");
    expect(bot.threadId).toBe(second.threadId);
    expect(changes).not.toHaveBeenCalled();
  });

  it("restores a thread edit, including the bot's unread mark, when it cannot be saved", () => {
    const { store, bot, first } = storeWithTwoThreads();
    failNextSave(store);

    expect(() => store.patchTask(bot.id, first.threadId, { title: "Renamed", unread: true, archivedAt: 1 })).toThrow(RegistrySaveError);
    expect(first).toMatchObject({ unread: false });
    expect(first.title).not.toBe("Renamed");
    expect(first.archivedAt).toBeUndefined();
    expect(bot.unread).toBeFalsy();
  });

  it("keeps a revoked approval live when its save fails, and never applies an unsaved widening", () => {
    const { store, bot, second } = storeWithTwoThreads();
    store.patchTask(bot.id, second.threadId, { approvalMode: "full", autoApprove: false, alwaysAllow: ["tool-a"] });
    failNextSave(store);

    expect(() => store.patchTask(bot.id, second.threadId, { approvalMode: "ask", autoApprove: false, alwaysAllow: [] })).toThrow(RegistrySaveError);
    expect(second).toMatchObject({ approvalMode: "ask", alwaysAllow: [] });
    expect(new Store(selection).taskByThread(bot.id, second.threadId)).toMatchObject({ approvalMode: "full" });

    failNextSave(store);
    expect(() => store.patchTask(bot.id, second.threadId, { approvalMode: "full" })).toThrow(RegistrySaveError);
    expect(second.approvalMode).toBe("ask");
    failNextSave(store);
    expect(() => store.patchTask(bot.id, second.threadId, { alwaysAllow: ["tool-b"] })).toThrow(RegistrySaveError);
    expect(second.alwaysAllow).toEqual([]);
  });

  it("keeps a revocation of permissions a thread inherits from its bot", () => {
    const { store, bot, second } = storeWithTwoThreads();
    store.patchBot(bot.id, { approvalMode: "full", alwaysAllow: ["tool-a", "tool-b"] });
    delete second.approvalMode;
    delete second.autoApprove;
    delete second.alwaysAllow;
    failNextSave(store);

    expect(() => store.patchTask(bot.id, second.threadId, { approvalMode: "auto", alwaysAllow: ["tool-a"] })).toThrow(RegistrySaveError);
    expect(second).toMatchObject({ approvalMode: "auto", alwaysAllow: ["tool-a"] });
    expect(store.projectBotForTask(bot.id, second.threadId)).toMatchObject({ approvalMode: "auto", alwaysAllow: ["tool-a"] });
  });

  it("keeps a thread and its conversation when its deletion cannot be saved, and deletes both on retry", () => {
    const { store, bot, first, second, changes } = storeWithTwoThreads();
    store.appendMessage(second.threadId, { role: "user", kind: "text", text: "Keep this conversation" });
    changes.mockClear();
    failNextSave(store);

    expect(() => store.deleteTasks(bot.id, [second.threadId])).toThrow("Couldn't save the thread deletion");
    expect(store.tasks(bot.id).map((task) => task.threadId)).toEqual([second.threadId, first.threadId]);
    expect(new Store(selection).messagesFor(second.threadId).map((message) => message.text)).toEqual(["Keep this conversation"]);
    expect(bot.threadId).toBe(second.threadId);
    expect(changes).not.toHaveBeenCalled();
    expect(new Store(selection).tasks(bot.id)).toHaveLength(2);

    expect(store.deleteTasks(bot.id, [second.threadId])?.deleted).toEqual([second.threadId]);
    expect(bot.threadId).toBe(first.threadId);
    expect(changes).toHaveBeenCalledWith({ type: "thread.deleted", threadId: second.threadId });
    expect(new Store(selection).tasks(bot.id).map((task) => task.threadId)).toEqual([first.threadId]);
    expect(new Store(selection).messagesFor(second.threadId)).toEqual([]);
  });

  it("keeps what already happened in memory and saves it with the next write", () => {
    const { store, bot, first, second } = storeWithTwoThreads();
    failNextSave(store);

    expect(() => store.setResumeCursor(bot.id, "claude", "session-three"))
      .toThrow("Couldn't save the conversation's engine session: another program is holding Takodachi's bots.json, or its folder is read-only.");
    expect(second.resumeCursors.claude).toBe("session-three");
    failNextSave(store);
    expect(() => store.setHandedMessages(bot.id, second.threadId, "claude", { session: "session-three", ids: [] }))
      .toThrow("Couldn't save what this conversation handed its engine");
    expect(second.handedMessages?.claude).toEqual({ session: "session-three", ids: [] });
    // when a person last wrote is a per-turn mark that saves within a second (store.saveBotsLater): nothing throws, and
    // it stays in memory for the next write
    store.setTaskAskedAt(bot.id, second.threadId, 1_234);
    expect(second.askedAt).toBe(1_234);

    store.patchTask(bot.id, first.threadId, { title: "Next write" });
    flushDeferredSaves();
    const reloaded = new Store(selection).taskByThread(bot.id, second.threadId);
    expect(reloaded?.resumeCursors.claude).toBe("session-three");
    expect(reloaded?.handedMessages?.claude).toEqual({ session: "session-three", ids: [] });
    expect(reloaded?.askedAt).toBe(1_234);
  });

  it("names the unsaved action and keeps the raw error as its cause", () => {
    const fullDisk = new RegistrySaveError("the thread's usage", Object.assign(new Error("ENOSPC: no space left on device"), { code: "ENOSPC" }));

    expect(fullDisk.message).toBe("Couldn't save the thread's usage: Takodachi couldn't write bots.json.");
    expect(fullDisk.cause).toMatchObject({ code: "ENOSPC" });
  });
});
