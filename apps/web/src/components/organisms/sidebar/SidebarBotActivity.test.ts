import { BellDot, CircleAlert, Clock3, Loader2 } from "@/icons";
import { describe, expect, it } from "vite-plus/test";
import type { Bot, Task } from "@/state/store";
import { botShowsUnread } from "@/lib/bot-unread";
import { t } from "@/lib/i18n";
import { attentionRowStatus, crossBotAttentionThreads, sidebarBotActivityTasks } from "./SidebarBotActivity";

const task = (threadId: string, title: string, extra: Partial<Task>): Task =>
  ({ threadId, title, createdAt: 0, ...extra }) as Task;
const bot = (id: string, name: string, threadId: string, tasks?: Task[], extra: Partial<Bot> = {}): Bot =>
  ({ id, name, threadId, tasks, ...extra }) as unknown as Bot;

describe("botShowsUnread", () => {
  it("keeps the bot flag when there is no task list", () => {
    expect(botShowsUnread(bot("s", "Solo", "s0", undefined, { unread: true }))).toBe(true);
    expect(botShowsUnread(bot("s", "Solo", "s0", undefined))).toBe(false);
    expect(botShowsUnread(bot("s", "Solo", "s0", [], { unread: true }))).toBe(true);
  });

  it("ignores a hidden routine execution and counts a visible unread thread", () => {
    const hiddenOnly = bot("r", "Runner", "r0", [
      task("r0", "Read chat", {}),
      task("r1", "Failed run", { routineRunId: "run-1", unread: true }),
    ], { unread: true });
    expect(botShowsUnread(hiddenOnly)).toBe(false);
    const visible = bot("p", "Plain", "p0", [
      task("p0", "Unread chat", { unread: true }),
      task("p1", "Failed run", { routineRunId: "run-1", unread: true }),
    ]);
    expect(botShowsUnread(visible)).toBe(true);
  });

  it("ignores an archived thread's unread reply", () => {
    const archived = bot("p", "Plain", "p0", [
      task("p0", "Read chat", {}),
      task("p1", "Put away", { archivedAt: 5, unread: true }),
    ], { unread: true });
    expect(botShowsUnread(archived)).toBe(false);
  });
});

describe("cross-bot attention", () => {
  it("collects only attention threads from every other bot, waiting first across bots", () => {
    const alpha = bot("a", "Alpha", "a0", [
      task("a0", "Idle chat", {}),
      task("a1", "Waiting approval", { activity: "waiting-on-you" }),
      task("a2", "Unread reply", { unread: true }),
    ]);
    const beta = bot("b", "Beta", "b0", [
      task("b0", "Building site", { busy: true, activity: "working" }),
      task("b1", "Wrapped long ago", {}),
    ]);
    const entries = crossBotAttentionThreads([alpha, beta], { b2: [{}] });
    expect(entries.map((entry) => entry.task.threadId)).toEqual(["a1", "b0", "a2"]);
  });

  it("shows who waits on you first, then work, then a wait on a teammate, then queued, then unread, and keeps the order within each", () => {
    const alpha = bot("a", "Alpha", "a0", [
      task("unread-b", "", { unread: true }),
      task("unread-a", "", { unread: true }),
      task("queued", "", {}),
      task("teammate", "", { busy: true, activity: "working", waitingForTeammates: true }),
      task("work", "", { busy: true, activity: "working" }),
      task("you", "", { activity: "waiting-on-you" }),
    ]);
    expect(crossBotAttentionThreads([alpha], { queued: [{}] }).map((entry) => entry.task.threadId)).toEqual(["you", "work", "teammate", "queued", "unread-b", "unread-a"]);
  });

  it("keeps queued threads", () => {
    const alpha = bot("a", "Alpha", "a0", [task("a0", "Idle chat", {})]);
    const beta = bot("b", "Beta", "b0", [task("b0", "Queued job", {})]);
    const entries = crossBotAttentionThreads([alpha, beta], { b0: [{}] });
    expect(entries.map((entry) => entry.task.threadId)).toEqual(["b0"]);
    expect(entries[0].task.queued).toBe(true);
  });

  it("falls back to the bot's own line when it has no task list yet", () => {
    const solo = bot("s", "Solo", "s0", undefined, { unread: true });
    expect(crossBotAttentionThreads([solo], {}).map((entry) => entry.task.threadId)).toEqual(["s0"]);
  });
  it("never offers a hidden bot or a routine run", () => {
    const hidden = bot("h", "Hidden", "h0", [task("h0", "Waiting", { activity: "waiting-on-you" })], { hidden: true });
    const runner = bot("r", "Runner", "r0", [task("r0", "Routine step", { routineRunId: "run-1", busy: true })]);
    const plain = bot("p", "Plain", "p0", [task("p0", "Unread note", { unread: true })]);
    expect(crossBotAttentionThreads([hidden, runner, plain], {}).map((entry) => entry.task.threadId)).toEqual(["p0"]);
  });

  it("keeps an archived thread out of the bot's rows, and offers it across bots only while it waits on the person", () => {
    const alpha = bot("a", "Alpha", "a0", [
      task("a0", "Idle chat", {}),
      task("a1", "Archived approval", { archivedAt: 5, activity: "waiting-on-you" }),
      task("a2", "Archived reply", { archivedAt: 5, unread: true }),
      task("a3", "Archived work", { archivedAt: 5, busy: true, activity: "working" }),
      task("a4", "Archived queue", { archivedAt: 0 }),
    ]);
    expect(sidebarBotActivityTasks(alpha, { a4: [{}] })).toEqual([]);
    expect(crossBotAttentionThreads([alpha], { a4: [{}] }).map((entry) => entry.task.threadId)).toEqual(["a1"]);
  });
});

describe("attentionRowStatus", () => {
  it("flags a waiting-on-you task with the CircleAlert icon", () => {
    const status = attentionRowStatus({ threadId: "t", title: "T", createdAt: 0, queued: false, activity: "waiting-on-you" });
    expect(status.label).toBe(t("task.waiting"));
    expect(status.Icon).toBe(CircleAlert);
  });

  it("flags a working task with the spinning Loader2 icon", () => {
    const status = attentionRowStatus({ threadId: "t", title: "T", createdAt: 0, queued: false, busy: true, activity: "working" });
    expect(status.label).toBe(t("chat.activity.working"));
    expect(status.Icon).toBe(Loader2);
  });

  it("flags a queued task with the Clock3 icon", () => {
    const status = attentionRowStatus({ threadId: "t", title: "T", createdAt: 0, queued: true });
    expect(status.label).toBe(t("task.queued"));
    expect(status.Icon).toBe(Clock3);
  });

  it("flags an unread task with the BellDot icon", () => {
    const status = attentionRowStatus({ threadId: "t", title: "T", createdAt: 0, queued: false, unread: true });
    expect(status.label).toBe(t("task.unread"));
    expect(status.Icon).toBe(BellDot);
  });
});
