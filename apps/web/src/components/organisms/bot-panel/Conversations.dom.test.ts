// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import type { Bot, Message, Task } from "@/state/store";

const fixture = vi.hoisted(() => ({
  dispatch: vi.fn(),
  wide: true,
  asked: [] as string[],
  lines: {} as Record<string, string>,
  fails: false,
}));
vi.mock("@/state/store", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/state/store")>();
  return {
    ...original,
    useStore: () => ({ state: original.initialState, dispatch: fixture.dispatch }),
  };
});
vi.mock("@/lib/use-media-query", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/use-media-query")>(),
  useMediaQuery: () => fixture.wide,
  usePhoneLayout: () => !fixture.wide,
}));

const { BotConversations, CONVERSATIONS_SHOWN } = await import("./Conversations");
const { forgetAnswers } = await import("@/state/server-data/kept-answers");
const { loadLocale, setLocale, t } = await import("@/lib/i18n");
const { publishLiveFrame } = await import("@/lib/live-events");

const now = Date.now();
const task = (threadId: string, title: string, order: number, extra: Partial<Task> = {}): Task =>
  ({ threadId, title, createdAt: now - 86_400_000, updatedAt: now - order * 60_000, lastThreadOrderAt: now - order * 60_000, ...extra });
const tasks: Task[] = [
  task("launch", "Translate the launch post", 1, { unread: true }),
  task("who", "Who am I?", 2),
  task("pricing", "Competitor pricing", 3, { busy: true, activity: "working", turnStartedAt: now - 72_000 }),
  task("deck", "Summarise the board deck", 4),
  task("podcasts", "Find three podcasts about agents", 5),
  task("hiring", "Draft the hiring post", 6, { pinned: true }),
  task("compare", "Compare two note apps", 7),
  task("trip", "Plan the Lisbon trip", 8),
  task("taxes", "Sort the tax receipts", 9),
  task("gift", "Birthday gift ideas", 10),
  task("run", "Morning brief run", 0, { routineRunId: "run-1" }),
  task("apart", "Worked apart", 0, { background: true }),
];
const reply = (threadId: string, text: string): Message => ({ id: `${threadId}-reply`, role: "bot", kind: "text", text, at: now });
const lines: Record<string, string> = {
  launch: "Done. Want me to translate another post?",
  pricing: "Pricing compared, table attached",
  deck: "Five key points and two risks",
  podcasts: "Three shows with episode links",
  hiring: "Draft ready for review",
  compare: "One extracts, the other decides",
};
const research = (extra: Partial<Bot> = {}): Bot => ({
  id: "research", threadId: "who", name: "Research", title: "", description: "", notifications: true, color: "green",
  unread: true, modelSelection: { instanceId: "fake", model: "fake" }, tasks, messages: [reply("who", "You're the owner of this install")],
  ...extra,
});

let host: HTMLDivElement;
let root: Root;
const render = (bot: Bot | null) => flushSync(() => root.render(bot && createElement(BotConversations, { bot })));
const settle = async () => {
  await new Promise((resolve) => setTimeout(resolve, 80));
};
const listed = () => [...host.querySelectorAll("[data-conversation]")].map((row) => row.getAttribute("data-conversation"));
const row = (threadId: string) => host.querySelector(`[data-conversation="${threadId}"]`)!;
const click = (element: Element | null) => {
  if (!element) throw new Error("nothing to click");
  flushSync(() => element.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 })));
};
const menuFor = (title: string) => {
  click(host.querySelector(`[aria-label="Actions for ${title}"]`));
  return vi.waitFor(() => {
    const items = [...document.querySelectorAll(`[role=menu][aria-label="Actions for ${title}"] [role=menuitem]`)];
    expect(items).not.toHaveLength(0);
    return items;
  });
};
const more = () => host.querySelector("[data-conversations-more]");
const type = (input: HTMLInputElement, value: string) => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
  flushSync(() => input.dispatchEvent(new Event("input", { bubbles: true })));
};

beforeEach(() => {
  fixture.dispatch.mockReset();
  fixture.wide = true;
  fixture.asked = [];
  fixture.lines = { ...lines };
  fixture.fails = false;
  forgetAnswers();
  setLocale("en");
  vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
    const path = new URL(String(input), "http://tako.test").href.replace("http://tako.test", "");
    const threadId = /^\/api\/threads\/([^/]+)\/messages/.exec(path)?.[1];
    if (!threadId) return new Response("{}", { status: 200, headers: { "content-type": "application/json" } });
    fixture.asked.push(path);
    if (fixture.fails) return new Response(JSON.stringify({ error: "busy" }), { status: 503, headers: { "content-type": "application/json" } });
    const line = fixture.lines[threadId];
    return new Response(JSON.stringify({ messages: line ? [reply(threadId, line)] : [], activeLeafId: null }), { status: 200, headers: { "content-type": "application/json" } });
  });
  document.documentElement.dataset.reducedMotion = "true";
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  flushSync(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

describe("a bot's conversations in its panel", () => {
  it("lists three, newest first, with the open one marked, and Show N more opens the rest", () => {
    render(research());
    expect(CONVERSATIONS_SHOWN).toBe(3);
    expect(listed()).toEqual(["hiring", "launch", "who"]);
    expect(row("who").querySelector('[data-sidebar-thread-row="who"]')!.getAttribute("aria-current")).toBe("page");
    expect(row("launch").querySelector("[aria-current]")).toBeNull();
    expect(listed()).not.toContain("run");
    expect(more()!.textContent).toBe("Show 7 more");
    expect(more()!.getAttribute("aria-expanded")).toBe("false");

    click(more());
    expect(listed()).toEqual(["hiring", "launch", "who", "pricing", "deck", "podcasts", "compare", "trip", "taxes", "gift"]);
    expect(more()!.textContent).toBe("Show fewer");
    click(more());
    expect(listed()).toHaveLength(3);
  });

  it("keeps the open conversation listed when it is older than the first three", () => {
    render(research({ threadId: "gift", messages: [] }));
    expect(listed()).toEqual(["hiring", "launch", "who", "gift"]);
    expect(more()!.textContent).toBe("Show 6 more");
  });

  it("offers only New conversation while the open one is the bot's only conversation", () => {
    render(research({ tasks: [task("who", "Who am I?", 2)] }));
    expect(host.querySelector("[data-conversations-new]")).not.toBeNull();
    expect(host.querySelector("[data-conversations-search]")).toBeNull();
    expect(host.querySelector('[role="list"]')).toBeNull();
    expect(listed()).toEqual([]);
  });

  it("sets the rows in the panel's type: never bolder than medium, a 12px time and a larger unread dot", () => {
    render(research());
    const list = host.querySelector('[role="list"]')!.className.split(" ");
    expect(list).toEqual(expect.arrayContaining(["[&_.font-semibold]:font-medium", "[&_time]:text-[12px]", "[&_time]:text-ink-tertiary", "[&_span.bg-accent]:size-2"]));
  });

  it("puts New conversation first, as a labelled button beside search", () => {
    render(research());
    const add = host.querySelector("[data-conversations-new]")!;
    expect(add.textContent).toBe("New conversation");
    expect(add.compareDocumentPosition(host.querySelector("[data-conversation]")!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(add.nextElementSibling).toBe(host.querySelector("[data-conversations-search]"));
  });

  it("shows no Show more when every conversation fits", () => {
    render(research({ tasks: tasks.slice(0, 3) }));
    expect(listed()).toHaveLength(3);
    expect(more()).toBeNull();
  });

  it("marks an unread reply with a dot, a pinned conversation with a pin, and a running one with how long it has worked", async () => {
    render(research());
    await settle();
    expect(row("launch").querySelector('[aria-label="Unread"]')).not.toBeNull();
    expect(row("who").querySelector('[aria-label="Unread"]')).toBeNull();
    expect(row("hiring").querySelector('svg[aria-label="Pin"]')).not.toBeNull();
    expect(row("launch").querySelector('svg[aria-label="Pin"]')).toBeNull();
    expect(row("pricing")).toBeNull();
    click(more());
    expect(row("pricing").querySelector("[data-thread-working]")!.textContent).toMatch(/^Working·1m 1[23]s$/);
    expect(host.querySelectorAll("[data-thread-working]")).toHaveLength(1);
  });

  it("shows each listed conversation's last line, fetching only the listed ones that are not open", async () => {
    render(research());
    await settle();
    expect(row("who").textContent).toContain("You're the owner of this install");
    expect(row("launch").textContent).toContain("Done. Want me to translate another post?");
    expect(row("hiring").textContent).toContain("Draft ready for review");
    expect(fixture.asked.sort()).toEqual([
      "/api/threads/hiring/messages?limit=8",
      "/api/threads/launch/messages?limit=8",
    ]);
  });

  it("shows the last lines at once when opened again, and asks nothing", async () => {
    render(research());
    await settle();
    fixture.asked = [];
    render(null);
    render(research());
    expect(row("launch").textContent).toContain("Done. Want me to translate another post?");
    expect(row("hiring").textContent).toContain("Draft ready for review");
    await settle();
    expect(fixture.asked).toEqual([]);
  });

  it("asks only for the conversation that went on, and keeps its old line up until the new one is in", async () => {
    render(research());
    await settle();
    fixture.asked = [];
    fixture.lines.launch = "Translated the second post";
    const wentOn = research({ tasks: tasks.map((one) => (one.threadId === "launch" ? { ...one, updatedAt: now } : one)) });
    render(wentOn);
    expect(row("launch").textContent).toContain("Done. Want me to translate another post?");
    await settle();
    expect(row("launch").textContent).toContain("Translated the second post");
    expect(fixture.asked).toEqual(["/api/threads/launch/messages?limit=8"]);
  });

  it("asks nothing for each step of a bot at work, and shows its question when it waits and its last line when it is done", async () => {
    const pricing = (minutesAgo: number, doing: Partial<Task>) => research({ tasks: [task("who", "Who am I?", 2), task("pricing", "Competitor pricing", minutesAgo, doing)] });
    const working: Partial<Task> = { busy: true, activity: "working", turnStartedAt: now - 600_000 };
    render(pricing(9, working));
    await settle();
    fixture.asked = [];
    for (const minutesAgo of [8, 7, 6]) {
      render(pricing(minutesAgo, working));
      await settle();
    }
    expect(fixture.asked).toEqual([]);
    fixture.lines.pricing = "Which currency should I use?";
    render(pricing(5, { ...working, activity: "waiting-on-you" }));
    await settle();
    expect(row("pricing").textContent).toContain("Which currency should I use?");
    fixture.lines.pricing = "The cheapest is twelve euros";
    render(pricing(4, {}));
    await settle();
    expect(row("pricing").textContent).toContain("The cheapest is twelve euros");
    expect(fixture.asked).toHaveLength(2);
  });

  it("says the last line in the language the person switched to", async () => {
    vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ messages: [{ id: "photo", role: "bot", kind: "text", text: "", attachments: [{ kind: "image", mime: "image/png", name: "chart.png" }], at: now }], activeLeafId: null }), { status: 200, headers: { "content-type": "application/json" } }));
    render(research());
    await settle();
    expect(row("launch").textContent).toContain(t("sidebar.preview.sent.image.one"));
    await loadLocale("de");
    render(research());
    await settle();
    expect(row("launch").textContent).toContain(t("sidebar.preview.sent.image.one"));
  });

  it("follows a conversation that was taken back to an earlier message", async () => {
    render(research());
    await settle();
    fixture.lines.launch = "Back at the first draft";
    publishLiveFrame({ kind: "thread", threadId: "launch", activeLeafId: "launch-reply" });
    await settle();
    expect(row("launch").textContent).toContain("Back at the first draft");
  });

  it("keeps the last line when asking again fails", async () => {
    render(research());
    await settle();
    fixture.fails = true;
    publishLiveFrame({ kind: "thread", threadId: "launch", activeLeafId: "launch-reply" });
    await settle();
    expect(row("launch").textContent).toContain("Done. Want me to translate another post?");
  });

  it("searches titles and last lines, and says when nothing matches", async () => {
    render(research());
    expect(host.querySelector("[data-conversations-query]")).toBeNull();
    click(host.querySelector("[data-conversations-search]"));
    const input = host.querySelector<HTMLInputElement>("[data-conversations-query]")!;
    expect(input.getAttribute("placeholder")).toBe("Search Research's conversations");
    type(input, "post");
    expect(listed()).toEqual(["hiring", "launch"]);
    expect(more()).toBeNull();
    await settle();
    type(input, "episode");
    await settle();
    expect(listed()).toEqual(["podcasts"]);
    type(input, "zebra");
    expect(listed()).toEqual([]);
    expect(host.textContent).toContain("Nothing matches “zebra”");

    const escape = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
    flushSync(() => input.dispatchEvent(escape));
    expect(escape.defaultPrevented).toBe(true);
    expect(host.querySelector("[data-conversations-query]")).toBeNull();
    expect(listed()).toHaveLength(3);
  });

  it("lists titles that start with the search ahead of titles that only contain it, whatever the case", () => {
    render(research({ tasks: [task("who", "Who am I?", 1), task("invest", "Investment report", 2), task("drafts", "Report drafts", 3)] }));
    click(host.querySelector("[data-conversations-search]"));
    type(host.querySelector<HTMLInputElement>("[data-conversations-query]")!, "REPORT");
    expect(listed()).toEqual(["drafts", "invest"]);
  });

  it("opens a conversation, and leaves the open one alone", () => {
    render(research());
    click(row("launch").querySelector('[data-sidebar-thread-row="launch"]'));
    expect(fixture.dispatch.mock.calls).toEqual([[{ type: "switchTask", botId: "research", threadId: "launch" }]]);
    fixture.dispatch.mockReset();
    click(row("who").querySelector('[data-sidebar-thread-row="who"]'));
    expect(fixture.dispatch).not.toHaveBeenCalled();
  });

  it("closes the panel after opening or starting a conversation at phone width", () => {
    fixture.wide = false;
    render(research());
    click(row("launch").querySelector('[data-sidebar-thread-row="launch"]'));
    expect(fixture.dispatch.mock.calls).toEqual([
      [{ type: "switchTask", botId: "research", threadId: "launch" }],
      [{ type: "toggleSettings", open: false }],
    ]);
    fixture.dispatch.mockReset();
    click(host.querySelector("[data-conversations-new]"));
    expect(fixture.dispatch.mock.calls).toEqual([[{ type: "newTask", botId: "research" }], [{ type: "toggleSettings", open: false }]]);
  });

  it("starts a new conversation from +, keeping the panel open on a wide window", () => {
    render(research());
    const add = host.querySelector("[data-conversations-new]")!;
    expect(add.textContent).toBe("New conversation");
    click(add);
    expect(fixture.dispatch.mock.calls).toEqual([[{ type: "newTask", botId: "research" }]]);
  });

  it("pins, archives, renames and deletes through the thread menu the sidebar uses", async () => {
    render(research());
    const items = await menuFor("Translate the launch post");
    expect(items.map((item) => item.textContent)).toEqual(expect.arrayContaining(["Copy link", "Rename thread", "Pin", "Archive", "Delete thread"]));
    click(items.find((item) => item.textContent === "Pin")!);
    await vi.waitFor(() => expect(document.querySelector("[role=menu]")).toBeNull());
    expect(fixture.dispatch.mock.calls).toEqual([[{ type: "updateTask", botId: "research", threadId: "launch", patch: { pinned: true } }]]);
    fixture.dispatch.mockReset();
    click((await menuFor("Translate the launch post")).find((item) => item.textContent === "Archive")!);
    expect(fixture.dispatch.mock.calls).toEqual([[{ type: "updateTask", botId: "research", threadId: "launch", patch: { archivedAt: expect.any(Number) } }]]);
  });

  it("never lists a routine's run, open, current or archived", () => {
    render(research({ threadId: "run", messages: [] }));
    expect(listed()).not.toContain("run");
    expect(listed()).not.toContain("apart");
    render(research({ tasks: tasks.map((one) => one.threadId === "run" ? { ...one, archivedAt: now - 1000 } : one) }));
    expect(listed()).not.toContain("run");
    const archived = host.querySelector("[data-conversations-archived]");
    if (archived) click(archived);
    expect(listed()).not.toContain("run");
  });

  it("keeps the search open when archiving leaves one conversation listed", () => {
    const two = [task("who", "Who am I?", 2), task("deck", "Summarise the board deck", 4)];
    render(research({ tasks: two }));
    click(host.querySelector("[data-conversations-search]"));
    type(host.querySelector<HTMLInputElement>("[data-conversations-query]")!, "deck");
    render(research({ tasks: [two[0]!, { ...two[1]!, archivedAt: now - 1000 }] }));
    expect(host.querySelector("[data-conversations-query]")).not.toBeNull();
    expect(host.querySelector("[data-conversations-search]")).not.toBeNull();
    expect(host.textContent).toContain("Nothing matches “deck”");
  });

  it("keeps the open conversation listed when it is archived and the only one left", () => {
    const two = [task("who", "Who am I?", 2, { archivedAt: now - 1000 }), task("deck", "Summarise the board deck", 4, { archivedAt: now - 2000 })];
    render(research({ tasks: two }));
    expect(listed()).toEqual(["who"]);
    expect(host.querySelector("[data-conversations-archived]")!.textContent).toBe("Archived (1)");
  });

  it("lists archived conversations under Archived (N), where they can be unarchived", async () => {
    render(research({ tasks: tasks.map((task) => task.threadId === "launch" || task.threadId === "deck" ? { ...task, archivedAt: now - 1000 } : task) }));
    expect(listed()).toEqual(["hiring", "who", "pricing"]);
    const archivedToggle = host.querySelector("[data-conversations-archived]")!;
    expect(archivedToggle.textContent).toBe("Archived (2)");
    expect(archivedToggle.getAttribute("aria-expanded")).toBe("false");
    click(archivedToggle);
    expect(listed()).toEqual(["hiring", "who", "pricing", "launch", "deck"]);
    click((await menuFor("Summarise the board deck")).find((item) => item.textContent === "Unarchive")!);
    expect(fixture.dispatch.mock.calls).toEqual([[{ type: "updateTask", botId: "research", threadId: "deck", patch: { archivedAt: null } }]]);
  });
});
