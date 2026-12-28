import { describe, expect, it, vi } from "vite-plus/test";
import { api, type Bot } from "@/state/store";
import { allThreadRows, deleteAllThreads, deleteAllThreadsCopy } from "./BotMenuDelete";

vi.mock("@/state/store", async (original) => ({ ...await original<typeof import("@/state/store")>(), api: vi.fn() }));

const bot: Bot = {
  id: "milo", threadId: "open", name: "Milo", title: "", description: "", notifications: true,
  color: "green", unread: false, messages: [], modelSelection: { instanceId: "fake", model: "test" },
  tasks: [
    { threadId: "open", title: "open chat", createdAt: 3 },
    { threadId: "pinned", title: "Pinned chat", createdAt: 2, pinned: true },
    { threadId: "run", title: "Morning brief run", createdAt: 1, routineRunId: "run-1" },
  ],
};

describe("delete all threads", () => {
  it("covers every thread except routine runs, with the open thread's running state", () => {
    const rows = allThreadRows({ ...bot, busy: true, activity: "working" });
    expect(rows.map((row) => row.threadId)).toEqual(["open", "pinned"]);
    expect(rows.find((row) => row.threadId === "open")).toMatchObject({ busy: true, activity: "working" });
  });

  it("says a new empty chat starts only when nothing is running, in one line", () => {
    const idle = deleteAllThreadsCopy(allThreadRows(bot));
    expect(idle.title).toBe("Delete all conversations (2)?");
    expect(idle.confirmLabel).toBe("Delete 2");
    expect(idle.body).toBe("Their messages go too. A new empty chat starts.");
    const running = deleteAllThreadsCopy(allThreadRows({ ...bot, busy: true, activity: "working" }));
    expect(running.body).toBe("Their messages go too. Project files are kept.");
  });

  it("sends every thread, running ones too, and says plainly which were kept", async () => {
    const post = vi.mocked(api);
    post.mockResolvedValueOnce({ deleted: ["pinned"], refused: [{ threadId: "open", reason: "busy" }], bot: { id: "milo" } });
    const dispatch = vi.fn();

    await deleteAllThreads({ ...bot, busy: true, activity: "working" }, dispatch);

    expect(post).toHaveBeenCalledWith("/api/bots/milo/tasks/delete", { method: "POST", body: JSON.stringify({ threadIds: ["open", "pinned"] }) });
    expect(dispatch).toHaveBeenLastCalledWith({ type: "notice", notice: { kind: "note", botName: null, text: "Deleted: 1. Kept because they are running: 1." } });
  });

  it("sends long lists in parts, stops at a failed part and says what already went", async () => {
    const post = vi.mocked(api);
    post.mockReset();
    post.mockResolvedValueOnce({ deleted: Array.from({ length: 200 }, (_, i) => `t${i}`), refused: [], bot: { id: "milo" } });
    post.mockRejectedValueOnce(new Error("The device is offline"));
    const dispatch = vi.fn();

    await deleteAllThreads({ ...bot, tasks: Array.from({ length: 450 }, (_, i) => ({ threadId: `t${i}`, title: "Chat", createdAt: i })) }, dispatch);

    expect(post.mock.calls.map(([, init]) => JSON.parse(String(init!.body)).threadIds.length)).toEqual([200, 200]);
    expect(dispatch).toHaveBeenCalledWith({ type: "error", message: "The device is offline" });
    expect(dispatch).toHaveBeenLastCalledWith(expect.objectContaining({ type: "notice", notice: expect.objectContaining({ text: expect.stringMatching(/^Deleted: 200\..*The device is offline/) }) }));
  });

  it("says nothing when every thread went", async () => {
    vi.mocked(api).mockResolvedValueOnce({ deleted: ["open", "pinned"], refused: [], bot: { id: "milo" } });
    const dispatch = vi.fn();
    await deleteAllThreads(bot, dispatch);
    expect(dispatch).not.toHaveBeenCalledWith(expect.objectContaining({ type: "notice" }));
  });
});
