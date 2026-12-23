import { describe, expect, it } from "vite-plus/test";
import { listedMessages } from "@/components/open-listed-bot";
import { lastLine, sidebarPreviewMessages, withNewerPreview } from "@/components/sidebar-preview";
import { botConversations } from "@/lib/bot-conversations";
import { botShowsUnread } from "@/lib/bot-unread";
import { botActivityAt } from "@/lib/sidebar-layout";
import { initialState, reducer, visibleMessages, type Bot, type Message } from "./store";

const intro: Message = { id: "intro", role: "bot", kind: "text", text: "Hi, I'm Pepper, your helper.", at: 1 };
const reply = (threadId: string, text: string, at = 10): Message => ({ id: `${threadId}-reply`, role: "bot", kind: "text", text, at, parentId: null });

const bot = (extra: Partial<Bot> = {}): Bot => ({
  id: "pepper", threadId: "main", name: "Pepper", title: "", description: "", notifications: true, color: "green",
  unread: false, busy: false, modelSelection: { instanceId: "claude", model: "m" }, approvalMode: "ask", alwaysAllow: [],
  messages: [intro], activeLeafId: intro.id,
  tasks: [
    { threadId: "main", title: "Main", createdAt: 1, activity: "idle", busy: false, unread: false, modelSelection: { instanceId: "claude", model: "m" }, approvalMode: "ask" },
    { threadId: "task", title: "Task", createdAt: 2, activity: "idle", busy: false, unread: false, modelSelection: { instanceId: "claude", model: "m" }, approvalMode: "ask" },
  ],
  ...extra,
}) as Bot;

const rowLine = (state: ReturnType<typeof reducer>) => {
  const row = state.bots[0]!;
  const visible = row.transcriptLoaded === false ? sidebarPreviewMessages(row) : visibleMessages(row);
  return lastLine(row, withNewerPreview(visible, row.previewMessages), []);
};

describe("a sidebar row's preview follows the newest message live", () => {
  it("shows a reply that lands in the bot's main chat while only a preview is loaded", () => {
    const start = { ...initialState, bots: [bot({ transcriptLoaded: false, messages: [], previewMessages: [intro] })], selectedId: "" };
    const next = reducer(start, { type: "messageAdded", threadId: "main", message: reply("main", "Done, I filed it.") });
    expect(rowLine(next)).toBe("Done, I filed it.");
  });

  it("shows a reply that lands in another task thread of the bot", () => {
    const start = { ...initialState, bots: [bot({ previewMessages: [intro] })], selectedId: "" };
    const next = reducer(start, { type: "messageAdded", threadId: "task", message: reply("task", "Routine finished.") });
    expect(rowLine(next)).toBe("Routine finished.");
    const patched = reducer(next, { type: "messagePatched", threadId: "task", message: { ...reply("task", "Routine finished, 3 items.") } });
    expect(rowLine(patched)).toBe("Routine finished, 3 items.");
  });

  it("leaves the row alone when a subagent works under the bot's chat with another bot, and follows one under its own chat", () => {
    const own = bot({ previewMessages: [intro] });
    const pair = { ...own.tasks![1]!, openedBy: { kind: "pair" as const, botId: "juno", name: "Juno", threadId: "juno-main", at: 1 } };
    const under = (threadId: string, parent: string) => ({ ...own.tasks![1]!, threadId, parent: { botId: "pepper", threadId: parent } });
    const start = { ...initialState, bots: [{ ...own, tasks: [own.tasks![0]!, pair, under("pair-helper", "task"), under("pair-helper-2", "pair-helper"), under("own-helper", "main")] }], selectedId: "" };
    const inPair = reducer(start, { type: "messageAdded", threadId: "pair-helper", message: reply("pair-helper", "I counted the pages for Juno.") });
    expect(rowLine(inPair)).toBe("Hi, I'm Pepper, your helper.");
    const deeper = reducer(inPair, { type: "messagePatched", threadId: "pair-helper-2", message: reply("pair-helper-2", "Nine pages.") });
    expect(rowLine(deeper)).toBe("Hi, I'm Pepper, your helper.");
    const ownWork = reducer(deeper, { type: "messageAdded", threadId: "own-helper", message: reply("own-helper", "Your inbox is sorted.") });
    expect(rowLine(ownWork)).toBe("Your inbox is sorted.");
  });

  it("keeps to the owner's own chat while a chat app's group talks, also with the group's chat open", () => {
    const own = bot({ mainThreadId: "main", tasks: undefined });
    const main = { ...bot().tasks![0]!, updatedAt: 1 }, club = { ...bot().tasks![1]!, threadId: "club", title: "Book club", unread: true, chatGroup: { app: "telegram" as const, chatId: "-1" } };
    const row = (state: ReturnType<typeof reducer>) => {
      const shown = state.bots[0]!;
      return { line: lastLine(shown, withNewerPreview(listedMessages(shown), shown.previewMessages), []), at: botActivityAt(shown), unread: botShowsUnread(shown) };
    };
    const quiet = { line: "Hi, I'm Pepper, your helper.", at: 1, unread: false };
    const talked = reducer({ ...initialState, bots: [{ ...own, tasks: [main, club] }], selectedId: "" }, { type: "messageAdded", threadId: "club", message: reply("club", "Next up is a long one.", 50) });
    expect(row(talked)).toEqual(quiet);
    expect(botConversations(talked.bots[0]!).map(({ threadId, unread }) => [threadId, unread])).toEqual([["main", false], ["club", true]]);

    const opened = reducer(talked, { type: "taskSwitched", bot: { ...talked.bots[0]!, threadId: "club", messages: [reply("club", "Next up is a long one.", 50)] } });
    expect(row(opened)).toEqual(quiet);
    const answered = reducer(opened, { type: "messageAdded", threadId: "main", message: reply("main", "Done, I filed it.", 60) });
    expect(row(answered)).toMatchObject({ line: "Done, I filed it.", at: 60 });
  });

  it("leaves the row alone when the bot answers another bot", () => {
    const own = bot({ previewMessages: [intro] });
    const pair = { ...own.tasks![1]!, openedBy: { kind: "pair" as const, botId: "juno", name: "Juno", threadId: "juno-main", at: 1 } };
    const start = { ...initialState, bots: [{ ...own, tasks: [own.tasks![0]!, pair] }], selectedId: "" };
    const next = reducer(start, { type: "messageAdded", threadId: "task", message: reply("task", "Your page is ready.") });
    expect(rowLine(next)).toBe("Hi, I'm Pepper, your helper.");
  });
});
