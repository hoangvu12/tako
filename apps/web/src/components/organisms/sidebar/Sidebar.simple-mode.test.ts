import { Children, createElement, isValidElement, type KeyboardEvent, type MemoExoticComponent, type MouseEvent, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { initialState, type AppState, type Bot } from "@/state/store";
import type { SidebarDensity } from "@/lib/sidebar-preferences";

const fixture = vi.hoisted(() => ({ advanced: false, admin: true as boolean | null, state: {} as Partial<AppState>, dispatch: vi.fn() }));

vi.mock("@/lib/use-owner-or-admin", () => ({ useOwnerOrAdmin: () => fixture.admin }));
vi.mock("@/components/organisms/app-frame/DesktopCapabilities", () => ({ useDesktopCapabilities: () => ({}) }));
vi.mock("react-dom", () => ({ createPortal: (node: ReactNode) => node }));
vi.mock("@/state/store", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/state/store")>();
  return { ...original, useStore: () => ({ state: { ...original.initialState, ...fixture.state }, dispatch: fixture.dispatch }) };
});

import { BotListItem, botRowProps, PinnedBotCircle, type BotRowProps } from "./Sidebar";
import { sidebarBotActivityTasks } from "./SidebarBotActivity";
import { noteTurnEvent, resetTurnLive } from "@/state/turn-status";
import type { RuntimeEvent } from "../../../../../../packages/shared/runtime-events";

const bot: Bot = {
  id: "atlas", threadId: "last-selected", name: "Atlas", title: "", description: "",
  notifications: true, color: "green", unread: true,
  modelSelection: { instanceId: "fake", model: "test" }, messages: [],
  projects: [{ id: "private-folder", name: "Quiet folder" }],
  tasks: [
    { threadId: "last-selected", title: "Last selected conversation", createdAt: 1 },
    { threadId: "idle-history", title: "Idle history", createdAt: 2, projectId: "private-folder" },
    { threadId: "approval", title: "review permission", createdAt: 3, busy: false, activity: "waiting-on-you", projectId: "private-folder" },
    { threadId: "working", title: "running job", createdAt: 4, busy: true, activity: "working" },
    { threadId: "queued", title: "next job", createdAt: 5 },
    { threadId: "unread", title: "Finished reply", createdAt: 6, unread: true },
  ],
};
const quiet: Bot = { ...bot, unread: false, tasks: bot.tasks!.filter((task) => !task.busy && !task.unread && !task.activity) };
const densities: SidebarDensity[] = ["comfortable", "icons"];
const botRow = (BotListItem as MemoExoticComponent<(props: BotRowProps) => ReactNode>).type;
const pinnedCircle = (PinnedBotCircle as MemoExoticComponent<(props: BotRowProps) => ReactNode>).type;
const rowProps = (density: SidebarDensity, candidate: Bot = bot) =>
  botRowProps({ ...initialState, ...fixture.state }, fixture.dispatch, candidate, { density, query: "", onMenu: vi.fn() });

type ElementProps = { children?: ReactNode; onClick?: (event: MouseEvent) => void; onKeyDown?: (event: KeyboardEvent) => void; [key: string]: unknown };
function findElement(tree: ReactNode, attribute: string, value: string): ReactElement<ElementProps> | undefined {
  for (const child of Children.toArray(tree)) {
    if (!isValidElement<ElementProps>(child)) continue;
    if (child.props[attribute] === value) return child;
    const found = findElement(child.props.children, attribute, value);
    if (found) return found;
  }
}

beforeEach(() => {
  fixture.admin = true;
  fixture.state = { bots: [bot], selectedId: "other-bot", activeView: "chat", pendingQueued: { queued: [{ queueId: "q", text: "next" }] } };
  fixture.dispatch.mockClear();
  vi.stubGlobal("window", { innerWidth: 1024, innerHeight: 768 });
  vi.stubGlobal("document", { body: {} });
  vi.stubGlobal("HTMLInputElement", class {});
});
afterEach(() => { vi.unstubAllGlobals(); });

describe("bot-first sidebar", () => {
  it("previews a tool step in plain words in Simple", () => {
    const messages: Bot["messages"] = [{ id: "step", role: "bot", kind: "activity", at: 1, tool: { name: "mcp__tako__computer_batch", ok: true } }];
    const candidate = { ...bot, messages, tasks: [], projects: [] };
    const markup = renderToStaticMarkup(createElement(BotListItem, rowProps("comfortable", candidate)));
    expect(markup).toContain("Use the screen");
    expect(markup).not.toContain("mcp__tako__computer_batch");
  });

  it.each(densities)("opens the last selected conversation on mouse or keyboard, %s density", (density) => {
    let tree: ReactNode;
    function Capture() { tree = botRow(rowProps(density, quiet)); return tree; }
    renderToStaticMarkup(createElement(Capture));
    const row = findElement(tree, "data-sidebar-bot-row", bot.id)!;
    row.props.onClick!({ type: "click", target: {} } as MouseEvent);
    expect(fixture.dispatch).toHaveBeenCalledExactlyOnceWith({ type: "select", id: bot.id });
    for (const key of ["Enter", " "]) {
      fixture.dispatch.mockClear();
      const preventDefault = vi.fn();
      row.props.onKeyDown!({ key, preventDefault } as unknown as KeyboardEvent);
      expect(preventDefault).toHaveBeenCalledOnce();
      expect(fixture.dispatch).toHaveBeenCalledExactlyOnceWith({ type: "select", id: bot.id });
    }
  });

  it("marks an unread row with one dot on its avatar, says so once, and keeps the row's words where they were", () => {
    const said = [{ id: "m", role: "bot", kind: "text", text: "Done.", at: 1 }] as Bot["messages"];
    const row = (unread: boolean) => renderToStaticMarkup(createElement(BotListItem, rowProps("comfortable", { ...bot, tasks: [], projects: [], unread, messages: said })));
    const nameLine = (markup: string) => /class="(flex items-baseline justify-between[^"]*)"/.exec(markup)?.[1];
    const unread = row(true);
    expect(unread.split('title="Unread activity"')).toHaveLength(2);
    expect(unread.indexOf('data-testid="unread-dot"')).toBeLessThan(unread.indexOf("data-row-words"));
    expect(unread).toContain('<span class="sr-only">Unread</span>');
    expect(row(false)).not.toContain("Unread");
    expect(nameLine(unread)).toBe(nameLine(row(false)));
  });

  it("shows only that a bot needs the person while it waits on them, unread or not", () => {
    const quiet = { ...bot, tasks: [], projects: [], messages: [], activity: "waiting-on-you" as const };
    for (const unread of [true, false]) {
      const markup = renderToStaticMarkup(createElement(BotListItem, rowProps("comfortable", { ...quiet, unread })));
      expect(markup).toContain('data-testid="waiting-dot" title="Needs you"');
      expect(markup).not.toContain('data-testid="unread-dot"');
    }
  });

  it("shows a waiting Simple row as grok's amber dot and preview, and a working one with no dot at all, with no badge or live region", () => {
    const quiet = { ...bot, tasks: [], projects: [], unread: false, messages: [] };
    const waiting = renderToStaticMarkup(createElement(BotListItem, rowProps("comfortable", { ...quiet, activity: "waiting-on-you" })));
    expect(waiting).toContain('data-testid="waiting-dot" title="Needs you"');
    expect(waiting).toContain("text-[#aa6300]");
    const asked = renderToStaticMarkup(createElement(BotListItem, rowProps("comfortable", { ...quiet, activity: "waiting-on-you", messages: [{ id: "q", role: "bot", kind: "text", text: "send the reply to vitaliu?", at: 1 }] } as Bot)));
    expect(asked).toContain(">Waiting for you: send the reply to vitaliu?</span>");
    expect(waiting).not.toContain(">!<");
    expect(waiting).not.toContain("font-semibold text-warning");
    expect(waiting).not.toContain('role="status"');
    const working = renderToStaticMarkup(createElement(BotListItem, rowProps("comfortable", { ...quiet, busy: true })));
    expect(working).not.toContain('data-testid="working-dot"');
    expect(working).toContain('<span class="sr-only">Working</span>');
    expect(working).not.toContain('role="status"');
    expect(working).toContain("[--row:var(--color-panel)]");
  });

  it("keeps a working bot's last words instead of the step it is on", () => {
    resetTurnLive();
    const said: Bot["messages"] = [{ id: "hi", role: "bot", kind: "text", at: 1, text: "Here are the leads from Monday." }];
    const leads = { threadId: "leads", title: "Leads", createdAt: 1 };
    const candidate: Bot = { ...bot, threadId: "leads", messages: said, unread: false, projects: [], tasks: [{ ...leads, busy: true, activity: "working" }], busy: true };
    noteTurnEvent({ eventId: "e1", provider: "claudeAgent", threadId: "leads", createdAt: "2026-10-28T12:00:00.000Z", turnId: "t1",
      type: "turn.progress", activity: "command", itemId: "c1", target: "scrape.py", quiet: { kind: "busy" } } as RuntimeEvent);
    const working = renderToStaticMarkup(createElement(BotListItem, rowProps("comfortable", candidate)));
    expect(working, "the row says the step alone, not how it is doing").not.toContain("Busy, no output yet");
    expect(working).toContain("Here are the leads from Monday.");
    expect(working).not.toContain("scrape.py");
    resetTurnLive();
  });

  it("keeps a working bot's line when a follow-up is queued, and says Queued once it is idle", () => {
    const said: Bot["messages"] = [{ id: "hi", role: "bot", kind: "text", at: 1, text: "Running long_job.py" }];
    const leads = { threadId: "leads", title: "Leads", createdAt: 1 };
    fixture.state = { ...fixture.state, pendingQueued: { leads: [{ queueId: "q", text: "then summarize it" }] } };
    const candidate: Bot = { ...bot, threadId: "leads", messages: said, unread: false, projects: [], tasks: [{ ...leads, busy: true, activity: "working" }], busy: true };
    const working = renderToStaticMarkup(createElement(BotListItem, rowProps("comfortable", candidate)));
    expect(working).toContain("Running long_job.py");
    expect(working).not.toContain(">Queued<");
    const idle = renderToStaticMarkup(createElement(BotListItem, rowProps("comfortable", { ...candidate, busy: false, tasks: [{ ...leads, busy: false, activity: "idle" }] })));
    expect(idle).toContain(">Queued<");
  });

  it("keeps a Simple row to its name and preview, with grok's main-bot star and no tooltip", () => {
    const instances = [{ instanceId: "fake", driverKind: "claude", displayName: "Claude", models: { options: [{ id: "test", label: "Sonnet" }] } }] as unknown as AppState["instances"];
    fixture.state = { ...fixture.state, instances, selectedId: bot.id };
    const candidate = { ...bot, title: "Research", chiefOfStaff: true, pinned: true, unread: false, tasks: [], projects: [], messages: [{ id: "m", role: "bot", kind: "text", text: "Done.", at: 1 }] } as Bot;
    let tree: ReactNode;
    function Capture() { tree = botRow({ ...rowProps("comfortable", candidate), main: true }); return tree; }
    const markup = renderToStaticMarkup(createElement(Capture));
    expect(markup).toMatch(/data-testid="main-bot-star" class="absolute bottom-0 right-0 flex size-\[9\.6px\] [^"]*bg-\[#f59312\][^"]*ring-\[var\(--row\)\]"><svg[^>]*data-icon-name="star"[^>]*aria-label="Main bot"/);
    expect(markup).toContain('<span class="sr-only">Main bot</span>');
    expect(markup).not.toContain('data-testid="chief-crown"');
    expect(markup).not.toContain("gi-pin");
    expect(markup).not.toMatch(/tabular-nums text-ink-secondary transition-opacity group-hover:opacity-0/);
    const row = findElement(tree, "data-sidebar-bot-row", bot.id)!;
    expect(row.props.title).toBeUndefined();
  });

  it.each(densities)("opens the thread a row or circle is marked for, on mouse or keyboard, %s density", (density) => {
    const trees: ReactNode[] = [];
    function Capture() { const tree = [botRow(rowProps(density)), pinnedCircle(rowProps(density))]; trees.push(...tree); return tree; }
    renderToStaticMarkup(createElement(Capture));
    for (const tree of trees) {
      const row = findElement(tree, "data-sidebar-bot-row", bot.id)!;
      fixture.dispatch.mockClear();
      row.props.onClick!({ type: "click", target: {} } as MouseEvent);
      expect(fixture.dispatch).toHaveBeenCalledExactlyOnceWith({ type: "switchTask", botId: bot.id, threadId: "approval" });
      if (!row.props.onKeyDown) continue;
      fixture.dispatch.mockClear();
      row.props.onKeyDown({ key: "Enter", preventDefault: vi.fn() } as unknown as KeyboardEvent);
      expect(fixture.dispatch).toHaveBeenCalledExactlyOnceWith({ type: "switchTask", botId: bot.id, threadId: "approval" });
    }
  });

  it.each(densities)("opens the thread the person last wrote in when threads are hidden, %s density", (density) => {
    const used = { ...quiet, mainThreadId: "idle-history" };
    const opened = { type: "switchTask", botId: bot.id, threadId: "idle-history" };
    const trees: ReactNode[] = [];
    function Capture() { const tree = [botRow(rowProps(density, used)), pinnedCircle(rowProps(density, used))]; trees.push(...tree); return tree; }
    renderToStaticMarkup(createElement(Capture));
    for (const tree of trees) {
      const row = findElement(tree, "data-sidebar-bot-row", bot.id)!;
      fixture.dispatch.mockClear();
      row.props.onClick!({ type: "click", target: {} } as MouseEvent);
      expect(fixture.dispatch).toHaveBeenCalledExactlyOnceWith(opened);
      if (!row.props.onKeyDown) continue;
      fixture.dispatch.mockClear();
      row.props.onKeyDown({ key: "Enter", preventDefault: vi.fn() } as unknown as KeyboardEvent);
      expect(fixture.dispatch).toHaveBeenCalledExactlyOnceWith(opened);
    }
  });
});

describe("activity-only escape hatch", () => {
  it("includes waiting approvals even with busy false and never treats aggregate activity as every sibling's status", () => {
    const tasks = sidebarBotActivityTasks({ ...bot, busy: true, activity: "waiting-on-you" }, fixture.state.pendingQueued!);
    expect(tasks.map((task) => task.threadId)).toEqual(["approval", "working", "queued", "unread"]);
  });
});
