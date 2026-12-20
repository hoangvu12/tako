import { describe, expect, it } from "vite-plus/test";

import { createAutomationDestinations, type AutomationDestinationDeps } from "./automation-destinations.ts";
import type { Routine, RoutineRun } from "./routines.ts";

function home(tasks: Array<{ threadId: string; title: string; archivedAt?: number; routineRunId?: string }>) {
  const byThread = new Map(tasks.map((task) => [task.threadId, task]));
  const store = {
    bot: (id: string) => (id === "bot" ? { id: "bot" } : { id }),
    taskByThread: (botId: string, threadId: string) => (botId === "bot" ? byThread.get(threadId) : undefined),
    groupByThread: () => undefined,
  } as unknown as AutomationDestinationDeps["store"];
  return createAutomationDestinations({ store, mainThread: () => "last-written" });
}

describe("where a bot's routine works and reports", () => {
  const made = { id: "r", name: "Stretch", botId: "bot", sourceThreadId: "set-here" } as Routine;
  const chats = [{ threadId: "set-here", title: "Planning" }, { threadId: "last-written", title: "Later" },
    { threadId: "archived", title: "Old", archivedAt: 5 }, { threadId: "a-run", title: "Run", routineRunId: "x" }];

  it("reports to the starred chat, whatever chat it was set in or reported to before, never keeping one as its own", () => {
    expect(home(chats).routine(made, false)).toEqual({ threadId: "last-written", main: true });
    expect(home(chats).routine({ ...made, resultsThreadId: "a-run" }, false)).toEqual({ threadId: "last-written", main: true });
    // a routine from before, whose runs reported to a chat of their own, moves to the starred chat
    expect(home(chats).routine({ ...made, resultsThreadId: "set-here" }, false)).toEqual({ threadId: "last-written", main: true });
    for (const gone of ["archived", "a-run", "deleted"]) expect(home(chats).routine({ ...made, sourceThreadId: gone }, false)).toEqual({ threadId: "last-written", main: true });
    expect(home(chats).routine({ ...made, sourceThreadId: undefined }, false)).toEqual({ threadId: "last-written", main: true });
    expect(home(chats).routine(made, true)).toEqual({ threadId: "last-written", main: true });
    expect(home(chats).sourceRoom(made)).toBeUndefined();
  });

  it("on a workspace several people use, keeps the chat a routine was given", () => {
    const byThread = new Map(chats.map((task) => [task.threadId, task]));
    const store = { bot: () => ({ id: "bot" }), taskByThread: (_botId: string, threadId: string) => byThread.get(threadId), groupByThread: () => undefined } as unknown as AutomationDestinationDeps["store"];
    const shared = createAutomationDestinations({ store, mainThread: () => "last-written", onePerson: () => false });
    expect(shared.routine({ ...made, resultsThreadId: "last-written" }, false)).toEqual({ threadId: "last-written" });
    expect(shared.routine(made, false)).toEqual({ threadId: "last-written", main: true });
  });
});

describe("where a bot's run works", () => {
  const run = { target: "bot", botId: "bot", routineId: "r", triggerSource: "schedule" } as const;
  const owned = (onePerson: boolean) => {
    const store = { bot: () => ({ id: "bot" }), taskByThread: () => undefined, groupByThread: () => undefined } as unknown as AutomationDestinationDeps["store"];
    return createAutomationDestinations({ store, mainThread: () => "starred", onePerson: () => onePerson });
  };

  it("works in the starred chat for the owner's routine, a Run now, a wait's follow-up and a routine handing on", () => {
    expect(owned(true).runChat(run)).toBe("starred");
    expect(owned(true).runChat({ ...run, triggerSource: "manual" })).toBe("starred");
    expect(owned(true).runChat({ ...run, triggerSource: "webhook", eventSource: "wait" })).toBe("starred");
    expect(owned(true).runChat({ ...run, triggerSource: "webhook", eventSource: "routine" })).toBe("starred");
  });

  it("works apart for words from outside, read-and-draft, the brief, a room goal and a shared workspace", () => {
    expect(owned(true).runChat({ ...run, triggerSource: "webhook" })).toBeUndefined();
    expect(owned(true).runChat({ ...run, triggerSource: "webhook", eventSource: "app" })).toBeUndefined();
    expect(owned(true).runChat({ ...run, access: "read-and-draft" })).toBeUndefined();
    expect(owned(true).runChat({ ...run, deliver: "brief" })).toBeUndefined();
    expect(owned(true).runChat({ ...run, target: "room-goal" })).toBeUndefined();
    expect(owned(false).runChat(run)).toBeUndefined();
  });

  it("works in the starred chat, else the open chat its routine was made in", () => {
    const chats = new Map<string, { threadId: string; archivedAt?: number; background?: true }>([["set-here", { threadId: "set-here" }],
      ["archived", { threadId: "archived", archivedAt: 5 }], ["apart", { threadId: "apart", background: true }]]);
    const store = { bot: () => ({ id: "bot" }), taskByThread: (_botId: string, threadId: string) => chats.get(threadId), groupByThread: () => undefined } as unknown as AutomationDestinationDeps["store"];
    const mine = (onePerson: boolean) => createAutomationDestinations({ store, mainThread: () => "starred", onePerson: () => onePerson });
    expect(mine(true).runChat({ ...run, sourceThreadId: "set-here" })).toBe("starred");
    expect(mine(true).runChat({ ...run, triggerSource: "manual", sourceThreadId: "set-here" })).toBe("starred");
    const unstarred = createAutomationDestinations({ store, mainThread: () => undefined, onePerson: () => true });
    expect(unstarred.runChat({ ...run, sourceThreadId: "set-here" })).toBe("set-here");
    for (const gone of ["archived", "apart", "deleted"]) expect(mine(true).runChat({ ...run, sourceThreadId: gone })).toBe("starred");
    expect(mine(true).runChat({ ...run, triggerSource: "webhook", sourceThreadId: "set-here" })).toBeUndefined();
    expect(mine(false).runChat({ ...run, sourceThreadId: "set-here" })).toBeUndefined();
  });

});

describe("where a routine made in a room reports", () => {
  const room = { id: "room", threadId: "room-main", memberIds: ["bot", "other"], tasks: [{ threadId: "room-main" }, { threadId: "room-side" }, { threadId: "room-old", archivedAt: 1 }] };
  const inRoom = (rooms: Array<typeof room & { dm?: boolean }>) => {
    const roomOf = (threadId: string) => rooms.find((candidate) => candidate.tasks.some((task) => task.threadId === threadId.replace(/:member:.*$/, "")));
    const store = {
      bot: (id: string) => ({ id }),
      taskByThread: () => undefined,
      groupByThread: roomOf,
      roomThreadOf: (threadId: string) => threadId.replace(/:member:.*$/, ""),
      groupTaskByThread: (groupId: string, threadId: string) => rooms.find((candidate) => candidate.id === groupId)?.tasks.find((task) => task.threadId === threadId),
    } as unknown as AutomationDestinationDeps["store"];
    return createAutomationDestinations({ store, mainThread: () => "main" });
  };
  const made = (sourceThreadId: string, botId = "bot") => ({ id: "r", name: "Standup", botId, sourceThreadId }) as Routine;

  it("reports to the room conversation it was made in, from a member's own run of it too", () => {
    expect(inRoom([room]).routine(made("room-main"), false)).toEqual({ threadId: "room-main" });
    expect(inRoom([room]).routine(made("room-side:member:bot"), false)).toEqual({ threadId: "room-side" });
  });

  it("falls back to the bot's main chat once the room or its conversation is gone, archived or the bot left", () => {
    expect(inRoom([room]).routine(made("room-old"), false)).toEqual({ threadId: "main", main: true });
    expect(inRoom([]).routine(made("room-main"), false)).toEqual({ threadId: "main", main: true });
    expect(inRoom([room]).routine(made("room-main", "left"), false)).toEqual({ threadId: "main", main: true });
    expect(inRoom([{ ...room, dm: true }]).routine(made("room-main"), false)).toEqual({ threadId: "main", main: true });
  });

  it("keeps a run from an open room apart, even one stored before it carried where it reports", () => {
    const run = { target: "bot", botId: "bot", routineId: "r", triggerSource: "schedule" } as RoutineRun;
    const store = {
      bot: (id: string) => ({ id }),
      taskByThread: () => undefined,
      groupByThread: (threadId: string) => room.tasks.some((task) => task.threadId === threadId) ? room : undefined,
      roomThreadOf: (threadId: string) => threadId,
      groupTaskByThread: (_: string, threadId: string) => room.tasks.find((task) => task.threadId === threadId),
    } as unknown as AutomationDestinationDeps["store"];
    const destinations = createAutomationDestinations({ store, mainThread: () => "main", onePerson: () => true });
    expect(destinations.runChat({ ...run, resultsThreadId: "room-main" })).toBeUndefined();
    expect(destinations.runChat({ ...run, sourceThreadId: "room-side" })).toBeUndefined();
    expect(destinations.runChat({ ...run, sourceThreadId: "room-old" })).toBe("main");
    expect(destinations.runChat(run)).toBe("main");
  });
});
