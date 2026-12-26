import { describe, expect, it } from "vite-plus/test";
import { activePath, applyChatMerge, mergeThread, planChatMerge, type ChatsSide, type ChatStore, type ThreadRows } from "./cloud-chat-merge.ts";
import type { Message, TaskRecord } from "./store.ts";

const line = (id: string, at: number, parentId: string | null, role: "user" | "bot" = "user", extra: Partial<Message> = {}): Message =>
  ({ id, at, parentId, role, kind: "text", text: `${id} says hi`, ...extra });
/** A chain in order: each row follows the one before it. */
const chain = (...rows: Array<[string, number, ("user" | "bot")?]>): Message[] =>
  rows.map(([id, at, role], index) => line(id, at, index ? rows[index - 1]![0] : null, role ?? (index % 2 ? "bot" : "user")));
const thread = (rows: Message[], leaf = rows.at(-1)?.id ?? null): ThreadRows => ({ rows, leaf });
const order = (rows: Message[], leaf: string | null) => activePath(rows, leaf).map((row) => row.id);
const task = (threadId: string, extra: Partial<TaskRecord> = {}): TaskRecord => ({ threadId, title: threadId, createdAt: 1, resumeCursors: {}, ...extra });
function side(bots: ChatsSide["bots"], threads: Record<string, Message[]>, leaves: Record<string, string> = {}): ChatsSide {
  return { bots, thread: (id) => thread(threads[id] ?? [], leaves[id] ?? threads[id]?.at(-1)?.id ?? null) };
}
/** What the Cloud holds after a plan's rows land, as the store would read it back. */
function landed(before: Message[], merge: ReturnType<typeof mergeThread>): Message[] {
  const links = new Map(merge.relinked.map((row) => [row.id, row.parentId]));
  return [...before.map((row) => links.has(row.id) ? { ...row, parentId: links.get(row.id)! } : row), ...merge.added];
}

describe("one conversation both have", () => {
  const shared = chain(["m1", 1], ["m2", 2]);
  it("places this computer's newer turns among My Cloud's by time, a turn at a time, and moves only the link of the row that now follows one", () => {
    const desktop = [...shared, line("d1", 10, "m2"), line("d2", 11, "d1", "bot"), line("d3", 30, "d2"), line("d4", 31, "d3", "bot")];
    const cloud = [...shared, line("c1", 20, "m2"), line("c2", 21, "c1", "bot")];
    const merged = mergeThread(thread(desktop), thread(cloud));
    expect(merged.added.map((row) => [row.id, row.parentId])).toEqual([["d1", "m2"], ["d2", "d1"], ["d3", "c2"], ["d4", "d3"]]);
    expect(merged.relinked).toEqual([{ id: "c1", parentId: "d2" }]);
    expect(merged.leaf).toBe("d4");
    expect(merged.synced).toBe(2);
    expect(order(landed(cloud, merged), merged.leaf)).toEqual(["m1", "m2", "d1", "d2", "c1", "c2", "d3", "d4"]);
    // Nothing but those rows' links: no row My Cloud has is in `added`.
    expect(merged.added.some((row) => cloud.some((existing) => existing.id === row.id))).toBe(false);
  });

  it("continues where My Cloud stopped when only this computer went on, without touching a row My Cloud has", () => {
    const merged = mergeThread(thread([...shared, line("d1", 10, "m2"), line("d2", 11, "d1", "bot")]), thread(shared));
    expect(merged).toMatchObject({ relinked: [], leaf: "d2" });
    expect(merged.added.map((row) => row.parentId)).toEqual(["m2", "d1"]);
  });

  it("puts this computer's older turns before My Cloud's newer ones, and keeps My Cloud's last line last", () => {
    const cloud = [...shared, line("c1", 50, "m2"), line("c2", 51, "c1", "bot")];
    const merged = mergeThread(thread([...shared, line("d1", 10, "m2"), line("d2", 11, "d1", "bot")]), thread(cloud));
    expect(merged.relinked).toEqual([{ id: "c1", parentId: "d2" }]);
    expect(merged.leaf).toBe("c2");
    expect(order(landed(cloud, merged), merged.leaf)).toEqual(["m1", "m2", "d1", "d2", "c1", "c2"]);
  });

  it("adds nothing the second time", () => {
    const desktop = [...shared, line("d1", 10, "m2"), line("d2", 11, "d1", "bot")];
    const cloud = [...shared, line("c1", 20, "m2")];
    const first = mergeThread(thread(desktop), thread(cloud));
    const after = landed(cloud, first);
    expect(mergeThread(thread(desktop), thread(after, first.leaf))).toMatchObject({ added: [], relinked: [], leaf: first.leaf });
  });

  it("keeps an edit branch this computer made as a branch, and its context summary stays behind with its children re-linked", () => {
    const desktop = [...shared, line("d1", 10, "m2"), line("summary", 11, "d1", "bot", { kind: "compaction" }), line("d2", 12, "summary", "bot"),
      line("edit", 13, "m2")];
    const merged = mergeThread(thread(desktop, "d2"), thread(shared));
    expect(merged.added.map((row) => [row.id, row.parentId])).toEqual([["d1", "m2"], ["d2", "d1"], ["edit", "m2"]]);
    expect(merged.leaf).toBe("d2");
  });

  it("a desktop path that forks from a row My Cloud is not showing stays that branch, and My Cloud's own view is unchanged", () => {
    const cloud = [...shared, line("c-edit", 5, "m1")];
    const merged = mergeThread(thread([...shared, line("d1", 10, "m2")]), thread(cloud, "c-edit"));
    expect(merged).toMatchObject({ relinked: [], leaf: "c-edit" });
    expect(merged.added.map((row) => row.parentId)).toEqual(["m2"]);
  });
});

describe("planning across bots", () => {
  const bots = [{ id: "ava", threadId: "main", tasks: [task("main")], projects: [{ id: "p1", name: "One" }] }];
  const cloudSide = (threads: Record<string, Message[]>, extraTasks: TaskRecord[] = []) =>
    side([{ ...bots[0]!, tasks: [task("main"), ...extraTasks] }], threads);

  it("adds a conversation My Cloud never had with only what a conversation is, and skips chats of bots it lacks", () => {
    const carried = task("new", { title: "Plan", createdAt: 100, projectId: "p1", approvalMode: "full", autoApprove: true, alwaysAllow: ["Bash"], cwd: "/Users/me/work",
      modelSelection: { instanceId: "local-llm", model: "m" }, resumeCursors: { claude: "session" }, lastInstanceId: "claude", unread: true, pinned: true,
      surface: { kind: "this-computer" } as never, handedMessages: {}, appliedCompactionId: "x" });
    const desktop = side(
      [{ ...bots[0]!, tasks: [task("main"), carried, task("in-gone-project", { createdAt: 100, projectId: "gone" })] }, { id: "only-here", threadId: "solo", tasks: [task("solo")] }],
      { main: chain(["m1", 1]), new: chain(["n1", 100], ["n2", 101]), "in-gone-project": chain(["g1", 100]), solo: chain(["s1", 5]),
        r9: chain(["h1", 5]), dm: chain(["dm1", 5]) });
    const plan = planChatMerge(desktop, cloudSide({ main: chain(["m1", 1]) }));
    expect(plan).toMatchObject({ conversations: 2, messages: 3, intoExisting: 0, skippedBots: 1, deleted: 0 });
    const added = plan.threads.find((entry) => entry.threadId === "new")!;
    expect(added.task).toEqual({ threadId: "new", title: "Plan", createdAt: 100, projectId: "p1", pinned: true, updatedAt: 101, lastThreadOrderAt: 101, resumeCursors: {}, unread: false });
    expect(plan.threads.find((entry) => entry.threadId === "in-gone-project")!.task).not.toHaveProperty("projectId");
    expect(plan.threads.map((entry) => entry.threadId).sort()).toEqual(["in-gone-project", "new"]);
  });

  it("leaves out a conversation My Cloud deleted: it has a message from before the newest one both share", () => {
    const desktop = side([{ ...bots[0]!, tasks: [task("main"), task("deleted-there", { createdAt: 1 }), task("since", { createdAt: 50 })] }],
      { main: chain(["m1", 1], ["m2", 40]), "deleted-there": chain(["old", 3], ["later", 60]), since: chain(["s1", 50]) });
    const plan = planChatMerge(desktop, cloudSide({ main: chain(["m1", 1], ["m2", 40]) }));
    expect(plan).toMatchObject({ conversations: 1, deleted: 1 });
    expect(plan.threads.map((entry) => entry.threadId)).toEqual(["since"]);
  });

  it("never adds a conversation My Cloud files under another bot, or over rows it already has", () => {
    const desktop = side([{ ...bots[0]!, tasks: [task("main"), task("elsewhere", { createdAt: 50 }), task("orphan", { createdAt: 50 })] }],
      { main: chain(["m1", 1]), elsewhere: chain(["e1", 50]), orphan: chain(["o1", 50]) });
    const cloud = side([{ ...bots[0]!, tasks: [task("main")] }, { id: "ben", threadId: "ben-main", tasks: [task("ben-main"), task("elsewhere")] }],
      { main: chain(["m1", 1]), elsewhere: chain(["theirs", 5]), orphan: chain(["stray", 5]) });
    expect(planChatMerge(desktop, cloud)).toMatchObject({ threads: [], conversations: 0, messages: 0 });
  });
});

describe("work from outside", () => {
  it("keeps the record when its lines merge into a conversation the other side already has", () => {
    const own = (more: Partial<TaskRecord> = {}) => ({ threadId: "chat", title: "Chat", createdAt: 1, resumeCursors: {}, ...more }) as TaskRecord;
    const bot = { id: "bot", threadId: "chat", tasks: [own()] };
    const plan = planChatMerge(side([{ id: "bot", threadId: "chat", tasks: [own({ outside: true })] }], { chat: [line("a", 1, null), line("b", 2, "a", "bot")] }),
      side([{ id: "bot", threadId: "chat", tasks: [own()] }], { chat: [line("a", 1, null)] }));
    expect(plan.threads).toEqual([expect.objectContaining({ threadId: "chat", outside: true })]);
    const store = { bots: [bot], bot: () => bot, importTranscript: () => {}, patchBot: () => null } as unknown as ChatStore;
    applyChatMerge(store, plan);
    expect(bot.tasks[0]!.outside).toBe(true);
  });
});
