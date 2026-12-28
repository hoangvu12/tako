// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { typeInto } from "@/testing/type-into";
import type { Bot, Task } from "@/state/store";

const fixture = vi.hoisted(() => ({ dispatch: vi.fn(), confirm: vi.fn(async (_request: { body?: unknown }) => true) }));
vi.mock("@/components/molecules/ConfirmDialog", async (importOriginal) => ({ ...await importOriginal<typeof import("@/components/molecules/ConfirmDialog")>(), askConfirm: fixture.confirm }));
vi.mock("@/state/store", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/state/store")>();
  return { ...original, useStore: () => ({ state: original.initialState, dispatch: fixture.dispatch }) };
});

const { ChatHeadPill } = await import("./ChatHeadPill");
const { botConversations } = await import("@/lib/bot-conversations");
const { ConversationsCard } = await import("@/components/organisms/bot-panel/ConversationsCard");

const now = Date.now();
const task = (threadId: string, title: string, minutesAgo: number, extra: Partial<Task> = {}): Task =>
  ({ threadId, title, createdAt: now - 86_400_000, updatedAt: now - minutesAgo * 60_000, ...extra });
const bot = (threadId: string, tasks: Task[], extra: Partial<Bot> = {}): Bot => ({
  id: "pepper", threadId, mainThreadId: "main", name: "Pepper", title: "", description: "", notifications: true, color: "purple",
  unread: false, modelSelection: { instanceId: "fake", model: "fake" }, tasks, messages: [], ...extra,
} as unknown as Bot);

const one = [task("main", "plan my week around the launch", 5)];
const two = [...one, task("older", "Quarter numbers", 90, { side: true }), task("fresh", "New thread", 1, { side: true }), task("run", "Morning run", 0, { routineRunId: "r" }), task("apart", "Worked apart", 0, { background: true }), task("gone", "Old one", 3, { archivedAt: 1 })];

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  fixture.dispatch.mockReset();
  fixture.confirm.mockReset();
  fixture.confirm.mockResolvedValue(true);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  flushSync(() => root.unmount());
  host.remove();
});
const many = [...one, ...["Lisbon trip", "Heater email", "Ramen spots", "Cover letter", "Movie picks"].map((title, index) => task(`side${index}`, title, 10 + index, { side: true }))];
const type = (input: HTMLInputElement, value: string) => typeInto(input, value);
const show = (node: ReturnType<typeof createElement>) => flushSync(() => root.render(node));
const pill = (of: Bot) => createElement(ChatHeadPill, { bot: of, avatar: { state: "idle", motion: "none", motionKey: 0, animated: false } as never, onToggle: vi.fn() });
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const click = async (element: Element | null) => {
  flushSync(() => (element as HTMLElement).dispatchEvent(new MouseEvent("click", { bubbles: true })));
  await settle();
};
const openSwitcher = () => click(host.querySelector("[data-chathead-crumb]"));
const switcher = () => document.querySelector("[data-conversation-switcher]");

describe("a bot's conversations", () => {
  it("lists the main one first, then the rest newest first, never a routine run or an archived one", async () => {
    expect(botConversations(bot("main", two)).map((entry) => entry.threadId)).toEqual(["main", "fresh", "older"]);
  });

  it("leaves the header exactly as it was for a bot with one conversation", async () => {
    show(pill(bot("main", one)));
    expect(document.querySelector("[data-chathead-crumb]")).toBeNull();
    expect(document.querySelector("[data-chathead-conversation]")).toBeNull();
    expect(document.querySelectorAll("button")).toHaveLength(1);
  });

  it("names the main chat in the crumb once the bot has another conversation", async () => {
    show(pill(bot("main", two)));
    expect(document.querySelector("[data-chathead-conversation]")!.textContent).toBe("Main chat");
  });

  it("names a side conversation by its title, and an untitled one as a conversation", async () => {
    show(pill(bot("older", two)));
    expect(document.querySelector("[data-chathead-conversation]")!.textContent).toBe("Quarter numbers");
    show(pill(bot("fresh", two)));
    expect(document.querySelector("[data-chathead-conversation]")!.textContent).toBe("New conversation");
  });

  it("opens a switcher from the crumb with main first and New conversation last, and switches on a click", async () => {
    show(pill(bot("main", two)));
    await openSwitcher();
    const menu = switcher()!;
    expect([...menu.querySelectorAll("[data-conversation]")].map((row) => row.getAttribute("data-conversation"))).toEqual(["main", "fresh", "older"]);
    expect(menu.querySelector("[data-conversation=main] time")!.textContent).toBe("5 min ago");
    const items = [...menu.querySelectorAll("[role=menuitem]")];
    expect(items.at(-1)!.textContent).toBe("New conversation");
    await click(menu.querySelector("[data-conversation=older] [data-conversation-open]"));
    expect(fixture.dispatch).toHaveBeenCalledWith({ type: "switchTask", botId: "pepper", threadId: "older" });
  });

  it("leaves Home and End to the search field, and Up from it goes to the last row", async () => {
    show(pill(bot("main", many)));
    await openSwitcher();
    const search = document.querySelector<HTMLInputElement>("[data-conversation-search]")!;
    const press = (key: string) => {
      const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
      flushSync(() => search.dispatchEvent(event));
      return event;
    };
    search.focus();
    for (const key of ["Home", "End"]) {
      expect(press(key).defaultPrevented).toBe(false);
      expect(document.activeElement).toBe(search);
    }
    press("ArrowUp");
    expect(document.activeElement).toBe([...document.querySelectorAll("[data-conversation-switcher] [role^=menuitem]")].at(-1));
  });

  it("starts a new conversation from the bottom of the switcher", async () => {
    show(pill(bot("main", two)));
    await openSwitcher();
    await click(document.querySelector("[data-conversation-new]"));
    expect(fixture.dispatch).toHaveBeenCalledWith({ type: "newTask", botId: "pepper" });
  });

  it("makes a conversation main from its row, and offers that only on rows that are not main", async () => {
    show(pill(bot("main", two)));
    await openSwitcher();
    expect(document.querySelector("[data-conversation=main] [data-conversation-set-main]")).toBeNull();
    await click(document.querySelector("[data-conversation=older] [data-conversation-set-main]"));
    expect(fixture.dispatch).toHaveBeenCalledWith({ type: "updateBot", botId: "pepper", patch: { mainThreadChoice: "older" } });
  });

  it("doesn't offer to make a group's chat the main one", async () => {
    show(pill(bot("main", [...two, task("club", "Book club", 2, { chatGroup: { app: "telegram", chatId: "-100200" } })])));
    await openSwitcher();
    expect(document.querySelector("[data-conversation=club] [data-conversation-open]")).not.toBeNull();
    expect(document.querySelector("[data-conversation=club] [data-conversation-set-main]")).toBeNull();
    expect(document.querySelector("[data-conversation=older] [data-conversation-set-main]")).not.toBeNull();
  });

  it("offers no search for a few conversations, and a title search once there are many", async () => {
    show(pill(bot("main", two)));
    await openSwitcher();
    expect(document.querySelector("[data-conversation-search]")).toBeNull();
    show(pill(bot("main", many)));
    const search = document.querySelector<HTMLInputElement>("[data-conversation-search]")!;
    type(search, "heater");
    expect([...document.querySelectorAll("[data-conversation-switcher] [data-conversation]")].map((row) => row.getAttribute("data-conversation"))).toEqual(["side1"]);
    flushSync(() => search.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
    expect(fixture.dispatch).toHaveBeenCalledWith({ type: "switchTask", botId: "pepper", threadId: "side1" });
    show(pill(bot("main", many)));
    await openSwitcher();
    type(document.querySelector<HTMLInputElement>("[data-conversation-search]")!, "nothing like it");
    expect(switcher()!.textContent).toContain("Nothing matches");
  });

  it("closes on Escape", async () => {
    show(pill(bot("main", two)));
    await openSwitcher();
    flushSync(() => document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })));
    await settle();
    expect(document.querySelector("[aria-expanded=true][data-chathead-crumb]")).toBeNull();
  });
});

describe("the bot panel's conversations", () => {
  it("shows nothing for a bot with one conversation", async () => {
    show(createElement(ConversationsCard, { bot: bot("main", one) }));
    expect(document.querySelector("[data-panel-card]")).toBeNull();
  });

  it("lists the same rows once there are two", async () => {
    show(createElement(ConversationsCard, { bot: bot("main", two) }));
    expect([...document.querySelectorAll("[data-conversation]")].map((row) => row.getAttribute("data-conversation"))).toEqual(["main", "fresh", "older"]);
    await click(document.querySelector("[data-conversation=fresh] [data-conversation-open]"));
    expect(fixture.dispatch).toHaveBeenCalledWith({ type: "switchTask", botId: "pepper", threadId: "fresh" });
  });

  it("searches a long list by title", async () => {
    show(createElement(ConversationsCard, { bot: bot("main", many) }));
    type(document.querySelector<HTMLInputElement>("[data-conversations-query]")!, "ramen");
    expect([...document.querySelectorAll("[data-conversation]")].map((row) => row.getAttribute("data-conversation"))).toEqual(["side2"]);
    const field = document.querySelector<HTMLInputElement>("[data-conversations-query]")!;
    flushSync(() => field.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
    expect(fixture.dispatch).toHaveBeenCalledWith({ type: "switchTask", botId: "pepper", threadId: "side2" });
  });
});

describe("deleting a conversation", () => {
  const rowMenu = () => document.querySelector('[role=menu][aria-label^="Actions for"]');
  const rowAction = (key: string) => rowMenu()!.querySelector(`[data-menu-key="${key}"]`);
  const hold = async (row: Element | null) => {
    flushSync(() => row!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2 })));
    await settle();
  };

  it("shows no ⋯ on any row; the row's menu opens on a right click or a hold", async () => {
    show(pill(bot("main", two)));
    await openSwitcher();
    await hold(document.querySelector("[data-conversation-switcher] [data-conversation=older] [data-conversation-open]"));
    expect(rowMenu()).not.toBeNull();
  });

  it("opens a menu on a right click whose Delete asks first, then deletes and closes the switcher", async () => {
    show(pill(bot("main", two)));
    await openSwitcher();
    await hold(document.querySelector("[data-conversation=older] [data-conversation-open]"));
    const remove = rowAction("delete")!;
    expect(remove.textContent).toBe("Delete conversation");
    await click(remove);
    expect(document.querySelector("[aria-expanded=true][data-chathead-crumb]")).toBeNull();
    expect(fixture.confirm).toHaveBeenCalledWith(expect.objectContaining({ title: "Delete conversation?", confirmLabel: "Delete conversation", tone: "danger" }));
    await settle();
    expect(fixture.dispatch).toHaveBeenCalledWith({ type: "deleteTask", botId: "pepper", threadId: "older" });
  });

  it("deletes nothing when the person cancels, and offers the main chat too", async () => {
    fixture.confirm.mockResolvedValue(false);
    show(pill(bot("main", two)));
    await openSwitcher();
    await hold(document.querySelector("[data-conversation=main] [data-conversation-open]"));
    await click(rowAction("delete"));
    expect(String(fixture.confirm.mock.calls[0]![0].body)).toContain("Main chat");
    await settle();
    expect(fixture.dispatch).not.toHaveBeenCalledWith(expect.objectContaining({ type: "deleteTask" }));
  });

  it("opens the same menu on a hold or a right click of the row, and keeps Delete off a conversation still working", async () => {
    show(pill(bot("main", [...two.filter((entry) => entry.threadId !== "older"), task("older", "Quarter numbers", 90, { side: true, busy: true })])));
    await openSwitcher();
    await hold(document.querySelector("[data-conversation=older] [data-conversation-open]"));
    expect(rowAction("delete")!.getAttribute("aria-disabled")).toBe("true");
  });

  it("deletes from the bot panel's rows the same way", async () => {
    show(createElement(ConversationsCard, { bot: bot("main", two) }));
    await hold(document.querySelector("[data-conversation=fresh] [data-conversation-open]"));
    await click(rowAction("delete"));
    await settle();
    expect(fixture.dispatch).toHaveBeenCalledWith({ type: "deleteTask", botId: "pepper", threadId: "fresh" });
  });

  it("never lists a routine run's conversation, even while it is open, in the panel or the header switcher", async () => {
    const listed = () => [...document.querySelectorAll("[data-conversation]")].map((row) => row.getAttribute("data-conversation"));
    show(createElement(ConversationsCard, { bot: bot("run", two) }));
    expect(listed()).not.toContain("run");
    expect(listed()).not.toContain("apart");
    show(pill(bot("run", two)));
    await openSwitcher();
    expect(listed()).not.toContain("run");
  });

  it("renames a side conversation from the header switcher too, keeping the switcher open on the new name", async () => {
    show(pill(bot("main", two)));
    await openSwitcher();
    await hold(document.querySelector("[data-conversation-switcher] [data-conversation=older] [data-conversation-open]"));
    await click(rowAction("rename"));
    const field = document.querySelector<HTMLInputElement>("[data-conversation-switcher] [data-conversation=older] [data-conversation-rename]")!;
    type(field, "Q3 numbers");
    flushSync(() => field.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
    expect(fixture.dispatch).toHaveBeenCalledWith({ type: "renameTask", botId: "pepper", threadId: "older", title: "Q3 numbers" });
    expect(switcher()).not.toBeNull();
    await hold(document.querySelector("[data-conversation-switcher] [data-conversation=main] [data-conversation-open]"));
    expect(rowMenu()).not.toBeNull();
    expect(rowAction("rename")).toBeNull();
  });

  it("keeps a rename unsent when the person presses Escape or leaves the name as it was", async () => {
    show(createElement(ConversationsCard, { bot: bot("main", two) }));
    await hold(document.querySelector("[data-conversation=older] [data-conversation-open]"));
    await click(rowAction("rename"));
    const field = document.querySelector<HTMLInputElement>("[data-conversation-rename]")!;
    type(field, "Something else");
    flushSync(() => field.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
    await hold(document.querySelector("[data-conversation=older] [data-conversation-open]"));
    await click(rowAction("rename"));
    flushSync(() => document.querySelector<HTMLInputElement>("[data-conversation-rename]")!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
    expect(fixture.dispatch).not.toHaveBeenCalledWith(expect.objectContaining({ type: "renameTask" }));
  });
});
