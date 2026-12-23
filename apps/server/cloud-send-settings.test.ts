import { describe, expect, it } from "vite-plus/test";
import { adoptConversationSettings, conversationSettings } from "./cloud-send-chats.ts";

/** A bot with one conversation, as My Cloud holds it; each change is recorded. */
function held(task: Record<string, unknown> = {}) {
  const bot = { id: "b1", threadId: "t-main", modelSelection: { instanceId: "claude", model: "s" }, projects: [{ id: "p1", name: "Launch" }], tasks: [{ threadId: "t1", ...task }] };
  const changes: unknown[] = [];
  const store = {
    bots: [bot],
    bot: (id: string) => (id === "b1" ? bot : undefined),
    taskByThread: (_bot: string, threadId: string) => bot.tasks.find((entry) => entry.threadId === threadId),
    patchTask: (_bot: string, threadId: string, patch: object) => { changes.push(["task", threadId, patch]); Object.assign(bot.tasks.find((entry) => entry.threadId === threadId)!, patch); return {}; },
  };
  return { store: store as never, changes, bot };
}
const allowed = { instance: (id: string) => id === "claude", approval: (_selection: unknown, mode: string) => mode !== "full" };

describe("a conversation's own settings", () => {
  it("go as this computer has them, without Custom approval", () => {
    const { store } = held({ approvalMode: "custom", autoApprove: false, snoozedUntil: 5, projectId: "p1", modelSelection: { instanceId: "claude", model: "o" } });
    expect(conversationSettings(store, { bot: "b1", threadId: "t1" })).toEqual({ snoozedUntil: 5, projectId: "p1", modelSelection: { instanceId: "claude", model: "o" } });
  });

  it("fill only what My Cloud's copy lacks, with an engine, approval level and project it has", () => {
    const settings = { modelSelection: { instanceId: "claude", model: "o" }, approvalMode: "edits" as const, snoozedUntil: 9, projectId: "p1" };
    const fresh = held();
    expect(adoptConversationSettings(fresh.store, [{ threadId: "t1", settings }], allowed)).toBe(1);
    expect(fresh.changes).toEqual([["task", "t1", { modelSelection: settings.modelSelection, approvalMode: "edits", autoApprove: false, snoozedUntil: 9, projectId: "p1" }]]);
    expect(adoptConversationSettings(fresh.store, [{ threadId: "t1", settings }], allowed), "taken once").toBe(0);

    const own = held({ snoozedUntil: 1, approvalMode: "ask" });
    adoptConversationSettings(own.store, [{ threadId: "t1", settings: { ...settings, modelSelection: { instanceId: "gone", model: "x" }, projectId: "p-unknown" } }], allowed);
    expect(own.changes, "My Cloud's own snooze and approval stay; an engine or project it lacks is left out").toEqual([]);
    const full = held();
    adoptConversationSettings(full.store, [{ threadId: "t1", settings: { approvalMode: "full" } }], allowed);
    expect(full.changes, "an approval level My Cloud does not allow on that model is left out").toEqual([]);
  });
});
