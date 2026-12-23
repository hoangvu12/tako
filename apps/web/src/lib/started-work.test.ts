import { describe, expect, it } from "vite-plus/test";
import type { Bot, Task } from "@/state/store";
import { runningCount, teammatesWorkingLabel, waitLabel, withStartedWorkWaits, workTree, type WorkNode } from "./started-work";

const task = (threadId: string, createdAt: number, extra: Partial<Task> = {}): Task => ({ threadId, title: threadId, createdAt, ...extra });
const bot = (id: string, tasks: Task[], extra: Partial<Bot> = {}): Bot => ({ id, name: id, threadId: tasks[0]!.threadId, tasks, ...extra } as Bot);
const under = (botId: string, threadId: string) => ({ parent: { botId, threadId } });
const listed = (nodes: readonly WorkNode[], depth = 0): string[] =>
  nodes.flatMap((node) => [`${"  ".repeat(depth)}${node.id}: ${node.state}${node.runningInBranch ? "" : ", ended"}`, ...listed(node.children, depth + 1)]);

describe("workTree", () => {
  const scout = bot("scout", [
    task("chat", 1),
    task("old-done", 2, { ...under("scout", "chat"), subagent: { status: "done" } }),
    task("tests", 3, { ...under("scout", "chat"), subagent: { status: "running" } }),
    task("new-done", 4, { ...under("scout", "chat"), subagent: { status: "failed" } }),
    task("port", 5, { ...under("scout", "chat"), busy: true, turnStartedAt: 900 }),
    task("port-lint", 6, { ...under("scout", "port"), subagent: { status: "done" } }),
    task("asks", 7, { ...under("scout", "chat"), activity: "waiting-on-you" }),
    task("unrelated", 8, { busy: true }),
  ]);
  const helper = bot("helper", [task("helper-chat", 1), task("review", 9, { ...under("scout", "chat") }), task("review-run", 10, { ...under("helper", "review"), busy: true })]);

  it("lists what a conversation started with each thread's own work under it: the one that needs the person first, the rest oldest first", () => {
    const tree = workTree([scout, helper], ["chat"]);
    expect(listed(tree)).toEqual([
      "asks: needs-you",
      "old-done: done, ended",
      "tests: working",
      "new-done: failed, ended",
      "port: working",
      "  port-lint: done, ended",
      "review: waiting",
      "  review-run: working",
    ]);
    expect(runningCount(tree)).toBe(5);
  });

  it("times a working thread from its turn's start and anything else from when it was started", () => {
    const since = Object.fromEntries(workTree([scout, helper], ["chat"]).map((node) => [node.id, node.since]));
    expect(since).toMatchObject({ port: 900, tests: 3 });
  });

  it("joins what several conversations started into one level", () => {
    expect(workTree([scout, helper], ["port", "review"]).map((node) => node.id)).toEqual(["port-lint", "review-run"]);
  });

  it("leaves a conversation between two bots out, whichever thread opened it", () => {
    const asked = bot("asked", [task("asked-chat", 1), task("old-work", 2, { openedBy: { botId: "scout", name: "scout", kind: "work", threadId: "chat", at: 2 }, busy: true })]);
    expect(workTree([scout, asked], ["chat"]).map((node) => node.id)).not.toContain("old-work");
  });

  it("has nothing for a conversation that started nothing", () => {
    expect(workTree([scout, helper], ["unrelated"])).toEqual([]);
  });
});

describe("withStartedWorkWaits", () => {
  const waitingOf = (bots: Bot[]) => bots.flatMap((each) => (each.tasks ?? []).filter((one) => one.waitingForTeammates).map((one) => one.threadId));

  it("marks an idle conversation as waiting while anything it started, however deep, still runs", () => {
    const scout = bot("scout", [task("chat", 1), task("job", 2, under("scout", "chat")), task("other", 3)]);
    const helper = bot("helper", [task("helper-chat", 1), task("deep", 4, { ...under("scout", "job"), subagent: { status: "running" } })]);
    const shown = withStartedWorkWaits({ bots: [scout, helper] });
    expect(waitingOf(shown.bots)).toEqual(["chat", "job"]);
    expect(shown.bots[0]!.waitingForTeammates).toBe(true);
  });

  it("words the wait for its own started work plainly, and keeps the teammate wording for a hand-off the server reports", () => {
    const scout = bot("scout", [task("chat", 1), task("one", 2, { ...under("scout", "chat"), subagent: { status: "running" } }), task("two", 3, { ...under("scout", "chat"), busy: true })]);
    const own = withStartedWorkWaits({ bots: [scout] }).bots;
    expect(waitLabel(own[0]!, "task.waitingOnTeammate")).toBe("Waiting");
    expect(waitLabel(own[0]!.tasks![0]!, "task.waitingOnTeammate")).toBe("Waiting");
    expect(teammatesWorkingLabel(own, own[0]!)).toBe("Working on 2 things");
    const single = withStartedWorkWaits({ bots: [bot("scout", [task("chat", 1), task("one", 2, { ...under("scout", "chat"), busy: true })])] }).bots;
    expect(teammatesWorkingLabel(single, single[0]!)).toBe("Working on 1 thing");

    const handed = bot("scout", [task("chat", 1, { waitingForTeammates: true }), task("one", 2, { ...under("scout", "chat"), busy: true })], { waitingForTeammates: true });
    const shown = withStartedWorkWaits({ bots: [handed] }).bots;
    expect(waitLabel(shown[0]!, "task.waitingOnTeammate")).toBe("Waiting on teammate");
    expect(teammatesWorkingLabel(shown, shown[0]!)).toBe("Teammates working");
  });

  it("leaves a conversation that is working, or asking the person, as it is", () => {
    const scout = bot("scout", [task("chat", 1, { busy: true }), task("asked", 2, { activity: "waiting-on-you" }),
      task("a", 3, { ...under("scout", "chat"), busy: true }), task("b", 4, { ...under("scout", "asked"), busy: true })], { busy: true });
    const state = { bots: [scout] };
    expect(withStartedWorkWaits(state)).toBe(state);
  });

  it("stops waiting once everything it started has ended", () => {
    const state = { bots: [bot("scout", [task("chat", 1), task("job", 2, { ...under("scout", "chat"), subagent: { status: "done" } }), task("gone", 3, { ...under("scout", "chat"), busy: true, archivedAt: 5 })])] };
    expect(withStartedWorkWaits(state)).toBe(state);
  });
});
