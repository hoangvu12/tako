import { createElement, type ComponentProps, type MemoExoticComponent, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { setLocale } from "@/lib/i18n";
import { formatUpdatedAt, orderedSidebarThreads, orderedThreadList, SidebarThreadRow, stampClock, threadByline, threadOpenerLabel, threadUpdatedLabel } from "./SidebarThreadRow";

type ThreadRowProps = ComponentProps<typeof SidebarThreadRow>;

// Stubs useState, useRef, useEffect and useLayoutEffect (state kept across re-renders, effects never run) so the row
// renders directly and its real More button can be clicked.
const rowHooks = vi.hoisted(() => {
  const slots: unknown[] = [];
  let cursor = 0;
  const begin = (fresh: boolean) => {
    cursor = 0;
    if (fresh) slots.length = 0;
  };
  const useState = (initial: unknown): [unknown, (value: unknown) => void] => {
    const index = cursor++;
    if (index >= slots.length) slots[index] = typeof initial === "function" ? (initial as () => unknown)() : initial;
    const setValue = (value: unknown) => {
      slots[index] = typeof value === "function" ? (value as (previous: unknown) => unknown)(slots[index]) : value;
    };
    return [slots[index], setValue];
  };
  return { begin, useState };
});

vi.mock("react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react")>();
  return {
    ...actual,
    useState: rowHooks.useState as unknown as typeof actual.useState,
    useRef: ((initial: unknown) => ({ current: initial })) as unknown as typeof actual.useRef,
    useContext: ((context: Parameters<typeof actual.useContext>[0]) => { try { return actual.useContext(context); } catch { return null; } }) as typeof actual.useContext,
    useEffect: (() => undefined) as unknown as typeof actual.useEffect,
    useLayoutEffect: (() => undefined) as unknown as typeof actual.useLayoutEffect,
  };
});

beforeEach(() => rowHooks.begin(true));
afterEach(() => setLocale("en"));

describe("sidebar thread visibility", () => {
  it("shows Queued only for idle threads, preserving Working and Waiting", () => {
    const render = (busy = false, activity?: "waiting-on-you") => renderToStaticMarkup(createElement(SidebarThreadRow, {
      task: { threadId: "queued", title: "next job", queued: true, busy, activity },
      ownerId: "scout",
      current: false, onSelect: vi.fn(), onRename: vi.fn(), onDelete: vi.fn(), locale: "en",
    }));
    expect(render()).toContain("next job · Queued");
    expect(render(true)).toContain("next job · Working");
    expect(render(true, "waiting-on-you")).toContain("next job · Waiting");
  });
});

describe("threads waiting on a teammate", () => {
  const render = (task: ThreadRowProps["task"], props: Partial<ThreadRowProps> = {}) =>
    renderToStaticMarkup(createElement(SidebarThreadRow, {
      task, ownerId: "scout", current: false, onSelect: vi.fn(), onRename: vi.fn(), onDelete: vi.fn(), locale: "en", ...props,
    }));
  it("shows the wait as a quiet label over the busy paint, never the work spinner", () => {
    const markup = render({ threadId: "dispatch", title: "Dispatch", waitingForTeammates: true, busy: true, activity: "working" });
    expect(markup).toContain('title="Dispatch · Waiting on teammate"');
    expect(markup).toContain('aria-label="Waiting on teammate"');
    expect(markup).not.toContain("animate-spin");
  });
  it("surfaces the live activity label the chat pane derives while the row works", () => {
    const markup = render({ threadId: "live", title: "Live work", busy: true, activity: "working" }, { activityLabel: "Reading a file" });
    expect(markup).toContain('title="Live work · Reading a file"');
    expect(markup).toContain('aria-label="Reading a file"');
  });
});

describe("threads a bot opened", () => {
  const openedBy = { botId: "scout", name: "Scout", at: 5 };
  const render = (task: ThreadRowProps["task"]) => renderToStaticMarkup(createElement(SidebarThreadRow, {
    task, ownerId: "scout", current: false, onSelect: vi.fn(), onRename: vi.fn(), onDelete: vi.fn(), locale: "en",
  }));
  it("says who opened the thread in plain words, and nothing for the person's own", () => {
    expect(threadOpenerLabel({ openedBy })).toBe("Opened by Scout");
    expect(threadOpenerLabel({})).toBeNull();
    expect(threadOpenerLabel({ openedBy: { ...openedBy, name: "  " } })).toBeNull();
  });
  it("shows the opener quietly under the title without changing the row's name or status", () => {
    const markup = render({ threadId: "qa", title: "QA PR 245", openedBy, activity: "waiting-on-you" });
    expect(markup).toContain("Opened by Scout");
    expect(markup).toContain('title="QA PR 245 · Waiting"');
    expect(markup.indexOf("QA PR 245")).toBeLessThan(markup.indexOf("Opened by Scout"));
    expect(render({ threadId: "own", title: "Quick question" })).not.toContain("opened by");
  });
  it("gives a bot-opened thread the same waiting and unread signals as any other", () => {
    const waiting = render({ threadId: "qa", title: "QA PR 245", openedBy, activity: "waiting-on-you", unread: true });
    expect(waiting).toContain('title="QA PR 245 · Waiting · Unread"');
    expect(waiting).toContain(">Waiting</span>");
    expect(waiting).toContain('aria-label="Unread"');
    expect(waiting).toContain("Opened by Scout");
  });
});

describe("snoozed threads", () => {
  it("treats snoozedUntil: 0 as snoozed, presence, not truthiness, and says so in the byline", () => {
    expect(threadByline({ snoozedUntil: 0 })).toBe("Snoozed");
    expect(threadByline({ archivedAt: 5, snoozedUntil: 0 })).toBe("Archived");
    expect(threadByline({})).toBeNull();
  });
  it("wakes a timed snooze once its moment passes, without waiting for a fresh snapshot", () => {
    const now = Date.now();
    expect(threadByline({ snoozedUntil: now - 1 })).toBeNull();
  });
});

describe("threads a bot closed", () => {
  const openedBy = { botId: "pm", name: "Parker", at: 5 };
  const closedBy = { botId: "pm", name: "Parker", at: 9 };
  const render = (task: ThreadRowProps["task"], current = false) => renderToStaticMarkup(createElement(SidebarThreadRow, {
    task, ownerId: "pm", current, onSelect: vi.fn(), onRename: vi.fn(), onDelete: vi.fn(), locale: "en",
  }));
  it("says who closed it under the title, dims the row, and says Closed in the tooltip", () => {
    expect(threadByline({ openedBy, closedBy: { ...closedBy, name: "Scout" } })).toBe("Closed by Scout");
    expect(threadByline({ openedBy })).toBe("Opened by Parker");
    expect(threadByline({})).toBeNull();
    const markup = render({ threadId: "h", title: "Helper 1", openedBy, closedBy });
    expect(markup).toContain("Closed by Parker");
    expect(markup).not.toContain("opened by");
    expect(markup).toContain('title="Helper 1 · Closed"');
    expect(markup).toContain('text-ink-tertiary">Helper 1</span>');
    expect(render({ threadId: "h", title: "Helper 1", closedBy, busy: true })).toContain('title="Helper 1 · Working"');
    expect(render({ threadId: "h", title: "Helper 1", closedBy }, true)).not.toContain('text-ink-tertiary">Helper 1</span>');
  });
});

describe("formatUpdatedAt", () => {
  it("uses the runtime locale and timezone, and skips a missing stamp", () => {
    const at = Date.UTC(2026, 0, 15, 0, 30);
    expect(formatUpdatedAt(at)).toBe(new Date(at).toLocaleString([], { dateStyle: "short", timeStyle: "short" }));
    expect(formatUpdatedAt(0)).toBe("");
    expect(formatUpdatedAt(Number.NaN)).toBe("");
    const markup = renderToStaticMarkup(createElement(SidebarThreadRow, {
      task: { threadId: "t", title: "notes", updatedAt: at },
      ownerId: "b", current: false, onSelect: vi.fn(), onRename: vi.fn(), onDelete: vi.fn(), locale: "en",
    }));
    expect(markup).toContain(formatUpdatedAt(at));
    expect(markup).toContain(new Date(at).toISOString());
  });
});

describe("threadUpdatedLabel", () => {
  const now = Date.UTC(2026, 8, 25, 12, 0, 0);
  const label = (ageMs: number) => threadUpdatedLabel(now - ageMs, now);

  it("sharpens the newest work, then falls back to the absolute date past a week", () => {
    expect(label(10_000)).toBe("Just now");
    expect(label(44_000)).toBe("Just now");
    expect(label(5 * 60_000)).toBe("5 min ago");
    expect(label(59 * 60_000)).toBe("59 min ago");
    expect(label(3 * 3_600_000)).toBe("3 h ago");
    expect(label(26 * 3_600_000)).toBe("Yesterday");
    expect(label(2 * 86_400_000)).toBe("2 d ago");
    expect(label(6 * 86_400_000)).toBe("6 d ago");
    expect(label(7 * 86_400_000)).toBe(formatUpdatedAt(now - 7 * 86_400_000));
  });

  it("keeps the seventh day relative until a full week has elapsed", () => {
    expect(label(6 * 86_400_000 + 12 * 3_600_000)).toBe("7 d ago");
  });

  it("keeps a same-day update in the hour tier until a full day has elapsed", () => {
    const morning = Date.UTC(2026, 8, 25, 0, 15, 0);
    const night = Date.UTC(2026, 8, 25, 23, 45, 0);
    expect(threadUpdatedLabel(morning, night)).toBe("24 h ago");
  });

  it("gives a row the clock exactly while its label reads relative", () => {
    const halfPastSix = 6 * 86_400_000 + 12 * 3_600_000;
    expect(stampClock(now - halfPastSix, now)).toBe(now);
    expect(stampClock(now - 7 * 86_400_000, now)).toBeUndefined();
    expect(stampClock(0, now)).toBeUndefined();
    expect(stampClock(now - 60_000, Number.NaN)).toBeUndefined();
    expect(threadUpdatedLabel(now - 60_000, Number.NaN)).toBe(formatUpdatedAt(now - 60_000));
  });

  it("skips a missing stamp and clamps a future clock to just now", () => {
    expect(threadUpdatedLabel(0, now)).toBe("");
    expect(threadUpdatedLabel(Number.NaN, now)).toBe("");
    expect(label(-30_000)).toBe("Just now");
  });

  it("renders relative on the row while the tooltip and the ISO stamp stay absolute", () => {
    const at = Date.now() - 5 * 60_000;
    const markup = renderToStaticMarkup(createElement(SidebarThreadRow, {
      task: { threadId: "t", title: "notes", updatedAt: at },
      ownerId: "b", current: false, now: Date.now(), onSelect: vi.fn(), onRename: vi.fn(), onDelete: vi.fn(), locale: "en",
    }));
    expect(markup).toContain("5 min ago");
    expect(markup).toContain(`title="notes · ${formatUpdatedAt(at)}"`);
    expect(markup).toContain(`dateTime="${new Date(at).toISOString()}"`);
  });

  it("keeps the absolute date when no shared clock is supplied", () => {
    const at = Date.now() - 5 * 60_000;
    const markup = renderToStaticMarkup(createElement(SidebarThreadRow, {
      task: { threadId: "t", title: "notes", updatedAt: at },
      ownerId: "b", current: false, onSelect: vi.fn(), onRename: vi.fn(), onDelete: vi.fn(), locale: "en",
    }));
    expect(markup).toContain(`>${formatUpdatedAt(at)}<`);
  });

  it("translates through the locale catalog", () => {
    setLocale("pt-br");
    expect(threadUpdatedLabel(now - 5 * 60_000, now)).toBe("Há 5 min");
    expect(threadUpdatedLabel(now - 26 * 3_600_000, now)).toBe("Ontem");
  });
});

describe("thread title direction", () => {
  const now = Date.UTC(2026, 8, 25, 12, 0, 0);
  const row = (title: string, openedBy?: { botId: string; name: string; at: number }) => renderToStaticMarkup(createElement(SidebarThreadRow, {
    task: { threadId: "t", title, updatedAt: now - 2 * 3_600_000, ...(openedBy ? { openedBy } : {}) },
    ownerId: "b", current: false, now, onSelect: vi.fn(), onRename: vi.fn(), onDelete: vi.fn(), locale: "en",
  }));
  const titleSpan = (markup: string, title: string) => {
    const match = markup.match(new RegExp(`<span dir="auto" class="([^"]*)">${title}</span>`));
    expect(match).not.toBeNull();
    return match?.[1] ?? "";
  };

  it("renders the title with dir=auto and leaves the time a fixed column", () => {
    const arabic = "انسخ محتوى الذكاء الاصطناعي وصمم منشورات";
    const arabicClass = titleSpan(row(arabic), arabic);
    const englishClass = titleSpan(row("new thread"), "new thread");
    const withByline = titleSpan(row("QA PR 245", { botId: "scout", name: "Scout", at: 1 }), "QA PR 245");
    for (const classes of [arabicClass, englishClass, withByline]) {
      expect(classes).toContain("min-w-0");
      expect(classes).toContain("flex-1");
      expect(classes).toContain("max-w-max");
      expect(classes).toContain("truncate");
    }
    expect(row("new thread")).toMatch(/<time [^>]*class="[^"]*\bshrink-0\b[^"]*"/);
    expect(row(arabic)).not.toContain("<button dir=");
  });
});

describe("orderedThreadList", () => {
  const task = (threadId: string, over: Record<string, unknown> = {}) => ({
    threadId,
    title: threadId,
    createdAt: 1,
    ...over,
  });

  it("pins first, then newest ordering message, and keeps equal stamps in stored order", () => {
    const ordered = orderedThreadList([
      task("old", { lastThreadOrderAt: 10 }),
      task("pinned-old", { pinned: true, lastThreadOrderAt: 5 }),
      task("new", { lastThreadOrderAt: 30 }),
      task("pinned-new", { pinned: true, lastThreadOrderAt: 20 }),
      task("tie-b", { lastThreadOrderAt: 10 }),
    ]);
    expect(ordered.map((item) => item.threadId)).toEqual(["pinned-new", "pinned-old", "new", "old", "tie-b"]);
  });

  it("does not let waiting or working outrank a newer idle thread", () => {
    const ordered = orderedThreadList([
      task("waiting", { lastThreadOrderAt: 1, activity: "waiting-on-you" }),
      task("fresh", { lastThreadOrderAt: 5 }),
    ]);
    expect(ordered.map((item) => item.threadId)).toEqual(["fresh", "waiting"]);
  });

  it("uses createdAt when the thread has never been updated", () => {
    const ordered = orderedThreadList([
      task("created-early", { createdAt: 1 }),
      task("created-late", { createdAt: 4 }),
    ]);
    expect(ordered.map((item) => item.threadId)).toEqual(["created-late", "created-early"]);
  });

  it("orders a reply completed at 120 above a person message at 110, retaining its display time of 100", () => {
    const ordered = orderedThreadList([
      task("person", { updatedAt: 110, lastThreadOrderAt: 110 }),
      task("reply", { updatedAt: 100, lastThreadOrderAt: 120 }),
    ]);
    expect(ordered.map((item) => item.threadId)).toEqual(["reply", "person"]);
    expect(ordered[0]).toMatchObject({ updatedAt: 100 });
  });
});

describe("orderedSidebarThreads", () => {
  const task = (threadId: string, over: Record<string, unknown> = {}) => ({
    threadId,
    title: threadId,
    busy: false,
    ...over,
  });

  it("floats attention tiers above idle threads and keeps idle stored order", () => {
    const ordered = orderedSidebarThreads([
      task("idle-a"),
      task("unread", { unread: true }),
      task("idle-b"),
      task("working", { busy: true }),
      task("idle-c"),
    ], "none");
    expect(ordered.map((t) => t.threadId)).toEqual(["working", "unread", "idle-a", "idle-b", "idle-c"]);
  });

  it("ranks waiting-on-you above working, and queued above unread", () => {
    const ordered = orderedSidebarThreads([
      task("unread", { unread: true }),
      task("queued", { queued: true }),
      task("working", { activity: "working" }),
      task("waiting", { activity: "waiting-on-you" }),
    ], "none");
    expect(ordered.map((t) => t.threadId)).toEqual(["waiting", "working", "queued", "unread"]);
  });

  it("keeps a teammate wait between working and queued even over the busy paint", () => {
    const ordered = orderedSidebarThreads([
      task("queued", { queued: true }),
      task("wait", { busy: true, activity: "working", waitingForTeammates: true }),
      task("work", { busy: true, activity: "working" }),
    ], "none");
    expect(ordered.map((t) => t.threadId)).toEqual(["work", "wait", "queued"]);
  });

  it("keeps the thread being looked at above idle threads but below attention tiers", () => {
    const ordered = orderedSidebarThreads([
      task("idle"),
      task("active"),
      task("waiting", { activity: "waiting-on-you" }),
    ], "active");
    expect(ordered.map((t) => t.threadId)).toEqual(["waiting", "active", "idle"]);
  });

  it("is stable within a tier", () => {
    const ordered = orderedSidebarThreads([
      task("unread-b", { unread: true }),
      task("unread-a", { unread: true }),
    ], "none");
    expect(ordered.map((t) => t.threadId)).toEqual(["unread-b", "unread-a"]);
  });
});

describe("archived threads", () => {
  const render = (task: ThreadRowProps["task"]) => renderToStaticMarkup(createElement(SidebarThreadRow, {
    task, ownerId: "scout", current: false, onSelect: vi.fn(), onRename: vi.fn(), onDelete: vi.fn(), locale: "en",
  }));
  it("says Archived under the title and dims the row, behind any live status", () => {
    expect(threadByline({ archivedAt: 5 })).toBe("Archived");
    expect(threadByline({ openedBy: { botId: "scout", name: "Scout", at: 1 }, archivedAt: 5 })).toBe("Archived");
    expect(threadByline({ openedBy: { botId: "scout", name: "Scout", at: 1 } })).toBe("Opened by Scout");
    expect(threadByline({ openedBy: { botId: "scout", name: "Scout", at: 1 }, archivedAt: 5, closedBy: { botId: "pm", name: "Parker", at: 2 } })).toBe("Closed by Parker");
    const markup = render({ threadId: "1", title: "Put away", archivedAt: 5 });
    expect(markup).toContain("Archived");
    expect(markup).toContain('text-ink-tertiary">Put away</span>');
    expect(render({ threadId: "1", title: "Put away", archivedAt: 5, busy: true })).toContain('title="Put away · Working · Archived"');
  });
  it("treats archivedAt: 0 as archived, because zero is a valid timestamp at the API boundary", () => {
    expect(threadByline({ archivedAt: 0 })).toBe("Archived");
    expect(render({ threadId: "1", title: "Put away", archivedAt: 0 })).toContain("Archived");
  });
});

type RowTask = ThreadRowProps["task"];
type RowProps = { children?: unknown; [key: string]: unknown };
type RowNode = { $$typeof?: unknown; type?: unknown; props?: RowProps; children?: unknown };

const renderRow = (task: RowTask, ownerId: string, fresh = true, extra: Partial<ThreadRowProps> = {}): RowNode => {
  rowHooks.begin(fresh);
  const row = (SidebarThreadRow as MemoExoticComponent<(props: ThreadRowProps) => ReactNode>).type;
  return row({ task, ownerId, current: false, onSelect: vi.fn(), onRename: vi.fn(), onDelete: vi.fn(), locale: "en", ...extra }) as RowNode;
};

const walk = (node: unknown, visit: (element: RowNode) => void): void => {
  if (Array.isArray(node)) {
    node.forEach((child) => walk(child, visit));
    return;
  }
  if (!node || typeof node !== "object") return;
  const element = node as RowNode;
  if (element.$$typeof !== undefined || element.type !== undefined) visit(element);
  walk(element.props?.children ?? element.children, visit);
};

const textOf = (node: unknown): string => {
  if (typeof node === "string") return node;
  if (Array.isArray(node)) return node.map(textOf).join("");
  if (!node || typeof node !== "object") return "";
  const element = node as RowNode;
  return textOf(element.props?.children ?? element.children);
};

const buttonWithLabel = (tree: RowNode, label: string) => {
  let found: RowNode | undefined;
  walk(tree, (element) => {
    if (!found && element.type === "button" && textOf(element).includes(label)) found = element;
  });
  return found;
};

const moreMenuButton = (tree: RowNode) => {
  let found: RowNode | undefined;
  walk(tree, (element) => {
    if (!found && element.props && "aria-expanded" in element.props) found = element;
  });
  return found;
};

describe("copy link", () => {
  it("writes the exact canonical link for the row's owner to the clipboard", () => {
    const writeText = vi.fn(() => Promise.resolve());
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    vi.stubGlobal("window", { innerWidth: 1024, innerHeight: 768 });
    vi.stubGlobal("document", { body: { nodeType: 1 } });
    const rows = [
      { task: { threadId: "qa-245", title: "QA PR 245" }, ownerId: "scout", link: "tako://thread/qa-245?bot=scout" },
      { task: { threadId: "monday-1", title: "Monday plan" }, ownerId: "standup", link: "tako://thread/monday-1?bot=standup" },
    ];
    for (const { task, ownerId, link } of rows) {
      const closed = renderRow(task, ownerId);
      expect(buttonWithLabel(closed, "Copy link")).toBeUndefined();
      const more = moreMenuButton(closed);
      expect(more?.props).toBeDefined();
      const openMenu = more!.props!.onClick as (event: unknown) => void;
      openMenu({ currentTarget: { getBoundingClientRect: () => ({ left: 100, bottom: 200 }) } });
      const menu = renderRow(task, ownerId, false);
      const copy = buttonWithLabel(menu, "Copy link");
      expect(copy).toBeDefined();
      expect(textOf(copy)).toContain("Copy link");
      (copy!.props!.onClick as () => void)();
      expect(writeText).toHaveBeenCalledTimes(1);
      expect(writeText).toHaveBeenCalledWith(link);
      writeText.mockClear();
    }
    vi.unstubAllGlobals();
  });
});

describe("refresh permissions", () => {
  const openMenu = (tree: RowNode) => {
    (moreMenuButton(tree)!.props!.onClick as (event: unknown) => void)({ currentTarget: { getBoundingClientRect: () => ({ left: 100, bottom: 200 }) } });
  };

  it("is offered only when the row can refresh, and stays disabled while the thread is working", () => {
    vi.stubGlobal("window", { innerWidth: 1024, innerHeight: 768 });
    vi.stubGlobal("document", { body: { nodeType: 1 } });
    const task = { threadId: "t1", title: "Fix the login" };
    openMenu(renderRow(task, "scout"));
    expect(buttonWithLabel(renderRow(task, "scout", false), "Refresh permissions")).toBeUndefined();

    const onRefreshPermissions = vi.fn();
    openMenu(renderRow(task, "scout", true, { onRefreshPermissions }));
    const offered = buttonWithLabel(renderRow(task, "scout", false, { onRefreshPermissions }), "Refresh permissions");
    expect(offered?.props?.disabled).toBe(false);
    expect(offered?.props?.title).toBe("Apply this bot's current approval level and saved approvals to this thread. Other threads stay as they are.");
    (offered!.props!.onClick as () => void)();
    expect(onRefreshPermissions).toHaveBeenCalledTimes(1);

    const working = { ...task, activity: "working" as const };
    openMenu(renderRow(working, "scout", true, { onRefreshPermissions }));
    const busy = buttonWithLabel(renderRow(working, "scout", false, { onRefreshPermissions }), "Refresh permissions");
    expect(busy?.props?.disabled).toBe(true);
    vi.unstubAllGlobals();
  });
});

describe("regenerate title", () => {
  const openMenu = (tree: RowNode) => {
    (moreMenuButton(tree)!.props!.onClick as (event: unknown) => void)({ currentTarget: { getBoundingClientRect: () => ({ left: 100, bottom: 200 }) } });
  };

  it("is offered next to Rename only when the caller can regenerate titles", () => {
    vi.stubGlobal("window", { innerWidth: 1024, innerHeight: 768 });
    vi.stubGlobal("document", { body: { nodeType: 1 } });
    const task = { threadId: "t1", title: "Fix the login" };
    openMenu(renderRow(task, "scout"));
    const plain = renderRow(task, "scout", false);
    expect(buttonWithLabel(plain, "Rename thread")).toBeDefined();
    expect(buttonWithLabel(plain, "Regenerate title")).toBeUndefined();

    const onRegenerateTitle = vi.fn();
    openMenu(renderRow(task, "scout", true, { onRegenerateTitle }));
    const offered = buttonWithLabel(renderRow(task, "scout", false, { onRegenerateTitle }), "Regenerate title");
    expect(offered?.props?.disabled).toBe(false);
    vi.unstubAllGlobals();
  });

  it("shows Regenerating… and stays disabled until the request settles", () => {
    vi.stubGlobal("window", { innerWidth: 1024, innerHeight: 768 });
    vi.stubGlobal("document", { body: { nodeType: 1 } });
    const task = { threadId: "t1", title: "Fix the login" };
    let settle: ((ok: boolean) => void) | undefined;
    const onRegenerateTitle = vi.fn((_task: unknown, onSettled: (ok: boolean) => void) => { settle = onSettled; });
    openMenu(renderRow(task, "scout", true, { onRegenerateTitle }));
    const idle = buttonWithLabel(renderRow(task, "scout", false, { onRegenerateTitle }), "Regenerate title")!;
    (idle.props!.onClick as () => void)();
    expect(onRegenerateTitle).toHaveBeenCalledTimes(1);

    const pending = buttonWithLabel(renderRow(task, "scout", false, { onRegenerateTitle }), "Regenerating…")!;
    expect(pending.props!.disabled).toBe(true);
    expect(pending.props!["aria-busy"]).toBe(true);
    (pending.props!.onClick as () => void)();
    expect(onRegenerateTitle).toHaveBeenCalledTimes(1);

    settle!(false);
    const again = buttonWithLabel(renderRow(task, "scout", false, { onRegenerateTitle }), "Regenerate title")!;
    expect(again.props!.disabled).toBe(false);
    vi.unstubAllGlobals();
  });
});

describe("Thread link", () => {
  it("shows the assigned link as a chip and removes it from the menu", () => {
    vi.stubGlobal("window", { innerWidth: 1024, innerHeight: 768 });
    vi.stubGlobal("document", { body: { nodeType: 1 } });
    const task = { threadId: "t1", title: "Fix the login", link: "https://github.com/o/r/pull/42" };
    const onLink = vi.fn();
    const closed = renderRow(task, "scout", true, { onLink });
    let chip: RowNode | undefined;
    walk(closed, (element) => { if (element.type === "a") chip = element; });
    expect(chip?.props).toMatchObject({ href: task.link, target: "_blank", "aria-label": "Open #42" });
    expect(textOf(chip)).toBe("#42");
    let other: RowNode | undefined;
    walk(renderRow({ ...task, link: "https://docs.example.com/plan" }, "scout", true, { onLink }), (element) => { if (element.type === "a") other = element; });
    expect(textOf(other)).toBe("Link");
    expect(other?.props?.["aria-label"]).toBe("Open https://docs.example.com/plan");
    (moreMenuButton(closed)!.props!.onClick as (event: unknown) => void)({ currentTarget: { getBoundingClientRect: () => ({ left: 100, bottom: 200 }) } });
    (buttonWithLabel(renderRow(task, "scout", false, { onLink }), "Remove link")!.props!.onClick as () => void)();
    expect(onLink).toHaveBeenCalledWith(task, null);
    const unlinked = { threadId: "t2", title: "No link" };
    (moreMenuButton(renderRow(unlinked, "scout", true, { onLink }))!.props!.onClick as (event: unknown) => void)({ currentTarget: { getBoundingClientRect: () => ({ left: 100, bottom: 200 }) } });
    expect(buttonWithLabel(renderRow(unlinked, "scout", false, { onLink }), "Remove link")).toBeUndefined();
    vi.unstubAllGlobals();
  });

  it("places the chip before the timestamp, outside the row button", () => {
    const now = Date.UTC(2026, 8, 25, 12, 0, 0);
    const markup = renderToStaticMarkup(createElement(SidebarThreadRow, {
      task: { threadId: "t", title: "Fix", updatedAt: now - 3_600_000, link: "https://github.com/o/r/pull/42" },
      ownerId: "b", current: false, now, onSelect: vi.fn(), onRename: vi.fn(), onDelete: vi.fn(), locale: "en",
    }));
    expect(markup.indexOf("</button>")).toBeLessThan(markup.indexOf(">#42</a>"));
    expect(markup.indexOf(">#42</a>")).toBeLessThan(markup.indexOf("<time"));
  });
});
