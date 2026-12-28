// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import type { Action, AppState, Bot, Task } from "@/state/store";
import { forgetAnswers } from "@/state/server-data/kept-answers";

const { BotEditorStore, initialState } = await import("@/state/store");
const { StartedWorkCard, StartedWorkPill, useStartedWorkJoined } = await import("./StartedWork");
const { CommandsTab } = await import("@/components/organisms/composer/CommandsTab");
const { ConversationsCard } = await import("@/components/organisms/bot-panel/ConversationsCard");
const { botWork } = await import("../../../../../../scripts/testing/fixtures/bot-work");

const task = (threadId: string, createdAt: number, extra: Partial<Task> = {}): Task => ({ threadId, title: threadId, createdAt, ...extra });
const bot = (id: string, name: string, tasks: Task[]): Bot => ({
  id, name, threadId: tasks[0]!.threadId, title: "", description: "", notifications: true, color: "purple", unread: false,
  modelSelection: { instanceId: "fake", model: "fake" }, tasks, messages: [],
} as unknown as Bot);
const under = (botId: string, threadId: string) => ({ parent: { botId, threadId } });

const JOBS: NonNullable<Task["commands"]> = [
  { id: "j1", label: "install", command: "pnpm install", startedAt: 1, state: "done", canStop: false },
  { id: "j2", label: "test watch", command: "pnpm test --watch", startedAt: 2, state: "running", canStop: true },
  { id: "j3", label: "dev server", command: "pnpm dev", startedAt: 3, state: "running", canStop: true },
];

const fleet = (ended: readonly string[] = [], commands?: Task["commands"]): Bot[] => {
  const subagent = (threadId: string, createdAt: number, parent = "chat") =>
    task(threadId, createdAt, { ...under("scout", parent), subagent: { status: ended.includes(threadId) ? "done" : "running" } });
  return [
    bot("scout", "Scout", [
      task("chat", 1, { commands }),
      task("old notes", 2, { ...under("scout", "chat"), subagent: { status: "done" } }),
      subagent("tests", 3),
      task("lint", 4, { ...under("scout", "chat"), subagent: { status: "failed" } }),
      task("port", 5, { ...under("scout", "chat"), busy: !ended.includes("port") }),
      subagent("port checks", 6, "port"),
    ]),
    bot("helper", "Helper", [task("helper-chat", 1), task("review", 7, { ...under("scout", "chat"), busy: !ended.includes("review") })]),
  ];
};

let host: HTMLDivElement;
let root: Root;
let state: AppState;
let failing = false;
const sent: Action[] = [];
const asked: Array<{ method: string; path: string }> = [];
const outputs: Record<string, { text: string; truncated: boolean; state?: "done" } | undefined> = {};

const storeOf = (of: AppState) => ({ state: of, dispatch: (action: Action) => { sent.push(action); }, flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} });

function show(bots: Bot[], threadId = "chat", panelOf?: Bot) {
  state = { ...initialState, bots };
  flushSync(() => root.render(createElement(BotEditorStore, { value: storeOf(state), children: [
    createElement(StartedWorkPill, { key: "pill", threadId, jumpShown: false, jump: null }),
    createElement(StartedWorkCard, { key: "card", threadId, botId: bots[0]!.id, joined: true }),
    createElement(Frame, { key: "frame" }),
    panelOf ? createElement("aside", { key: "panel" }, createElement(ConversationsCard, { bot: panelOf })) : null,
  ] })));
}
const Frame = () => createElement("i", { "data-joined": String(useStartedWorkJoined("chat")) });
const joined = () => host.querySelector<HTMLElement>("[data-joined]")!.dataset.joined;
const click = (element: Element | null | undefined) => flushSync(() => (element as HTMLElement).click());
const pill = () => host.querySelector<HTMLElement>("[data-started-pill]");
const openPill = (tab = "agents") => click(pill()!.querySelector(`[data-started-tab="${tab}"]`)!.closest("button"));
const tabs = () => [...host.querySelectorAll<HTMLElement>('[data-started-work] [role="tab"]')].map((tab) => `${tab.textContent}${tab.getAttribute("aria-selected") === "true" ? " (chosen)" : ""}`);
const commands = () => [...host.querySelectorAll<HTMLElement>("[data-started-command]")].map((row) => `${row.querySelector("[data-command-label]")!.textContent}: ${row.dataset.state}`);
const card = () => host.querySelector<HTMLElement>("[data-started-work]");
const rows = () => [...host.querySelectorAll<HTMLElement>("[data-started-work] [data-tree-row]")].flatMap((placed) => {
  const row = placed.querySelector<HTMLElement>("[data-started-row]");
  return row ? [`${"  ".repeat(Number(placed.dataset.depth))}${row.dataset.startedRow}: ${row.dataset.state}`] : [];
});
const showFinished = () => card()!.querySelector<HTMLElement>("[data-fold-show]");
const named = (label: string) => [...host.querySelectorAll<HTMLElement>("button")].find((button) => button.getAttribute("aria-label") === label);
const pointer = (type: "pointerenter" | "pointerleave", over: Element) => flushSync(() => {
  // React listens for the enter and leave of a pointer through the over and out events that bubble.
  over.dispatchEvent(new MouseEvent(type === "pointerenter" ? "pointerover" : "pointerout", { bubbles: true, relatedTarget: document.body }));
});

beforeEach(() => {
  forgetAnswers();
  sent.length = 0;
  asked.length = 0;
  for (const id of Object.keys(outputs)) delete outputs[id];
  vi.stubGlobal("fetch", async (path: string, init?: RequestInit) => {
    asked.push({ method: init?.method ?? "GET", path });
    const output = /\/commands\/([^/]+)\/output$/.exec(path);
    if (failing) return Response.json({ error: "busy" }, { status: 503 });
    if (!output) return Response.json({ stopped: true, stopping: true });
    const found = outputs[output[1]!];
    return found ? Response.json({ state: "running", ...found }) : Response.json({ error: "gone" }, { status: 404 });
  });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  show(fleet(["tests", "port", "port checks", "review"]));
  await vi.waitFor(() => expect(card()).toBeNull());
  flushSync(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

describe("what a chat started that still runs", () => {
  it("shows nothing for a chat whose started work has all ended", () => {
    show(fleet(["tests", "port", "port checks", "review"]));
    expect(pill()).toBeNull();
    expect(card()).toBeNull();
  });

  it("stays folded to a pill that counts what runs, and opens to the rows with each thread's own work under it", async () => {
    show(fleet());
    expect(card()).toBeNull();
    expect(pill()!.textContent).toBe("Subagents4");
    expect(joined()).toBe("false");
    openPill();
    expect(rows()).toEqual(["tests: working", "port: working", "  port checks: working", "review: working"]);
    expect(joined()).toBe("true");
    await vi.waitFor(() => expect(pill()).toBeNull(), { timeout: 3000 });
  });

  it("leaves the focus in the message box when a tab is tapped, so a phone's keyboard stays open", () => {
    const messageBox = document.createElement("textarea");
    host.before(messageBox);
    show(fleet([], JOBS));
    openPill();
    messageBox.focus();
    click(host.querySelector('[data-started-work] [data-started-tab="commands"]')!.closest('[role="tab"]'));
    expect(commands()).toContain("dev server: running");
    expect(document.activeElement).toBe(messageBox);
    messageBox.remove();
  });

  it("keeps what has ended behind a button that counts it, and hides it again", async () => {
    show(fleet());
    openPill();
    expect(showFinished()!.textContent).toBe("Show 2 finished");
    click(showFinished());
    expect(rows().slice(4)).toEqual(["lint: failed", "old notes: done"]);
    click(card()!.querySelector("[data-fold-hide]"));
    await vi.waitFor(() => expect(rows()).toHaveLength(4));
    expect(showFinished()!.textContent).toBe("Show 2 finished");
  });

  it("folds and opens a branch from its arrow", async () => {
    show(fleet());
    openPill();
    click(card()!.querySelector('[data-branch-toggle="port"]'));
    await vi.waitFor(() => expect(rows()).toEqual(["tests: working", "port: working", "review: working"]));
    click(card()!.querySelector('[data-branch-toggle="port"]'));
    expect(rows()).toContain("  port checks: working");
  });

  it("leaves a row that ends under the pointer where it is until the pointer has gone", async () => {
    show(fleet());
    openPill();
    const tree = card()!.querySelector("[data-fold-tree]")!;
    pointer("pointerenter", tree);
    show(fleet(["tests"]));
    expect(rows()).toEqual(["tests: done", "port: working", "  port checks: working", "review: working"]);
    pointer("pointerleave", tree);
    await vi.waitFor(() => expect(rows()).toEqual(["port: working", "  port checks: working", "review: working"]));
    expect(showFinished()!.textContent).toBe("Show 3 finished");
  });

  it("opens a row's thread, and stops a thread but offers no stop for an engine's subagent", () => {
    show(fleet());
    openPill();
    click(host.querySelector('[data-started-row="review"] button'));
    expect(sent).toContainEqual({ type: "openTab", tab: expect.objectContaining({ kind: "helper", botId: "helper", threadId: "review" }) });
    click(named("Stop port"));
    expect(sent).toContainEqual({ type: "interrupt", botId: "scout", threadId: "port" });
    expect(named("Stop tests")).toBeUndefined();
  });

  it("moves a branch behind the count as it ends, and goes once nothing runs", async () => {
    show(fleet());
    openPill();
    show(fleet(["tests"]));
    await vi.waitFor(() => expect(rows()).toEqual(["port: working", "  port checks: working", "review: working"]));
    expect(showFinished()!.textContent).toBe("Show 3 finished");
    show(fleet(["tests", "port", "port checks", "review"]));
    await vi.waitFor(() => expect(card()).toBeNull());
    expect(pill()).toBeNull();
  });

  it("folds back to the pill from its header", async () => {
    show(fleet());
    openPill();
    click(card()!.querySelector("[data-started-fold]"));
    await vi.waitFor(() => expect(pill()!.textContent).toBe("Subagents4"));
    await vi.waitFor(() => expect(joined()).toBe("false"));
  });

  it("counts the commands beside the subagents and opens on the one picked, each under its own tab", () => {
    show(fleet([], JOBS));
    expect([...pill()!.querySelectorAll("[data-started-tab]")].map((tab) => `${(tab as HTMLElement).dataset.startedTab} ${tab.textContent}`)).toEqual(["agents 4", "commands 2"]);
    openPill("commands");
    expect(tabs()).toEqual(["Subagents4", "Running2 (chosen)"]);
    expect(commands()).toEqual(["test watch: running", "dev server: running"]);
    expect(rows()).toEqual([]);
    expect(showFinished()!.textContent).toBe("Show 1 finished");
    click(showFinished());
    click(host.querySelector('[data-started-command="j1"] button'));
    expect(commands()[2]).toBe("install: done");
    click(host.querySelector('[data-started-work] [role="tab"]'));
    expect(tabs()).toEqual(["Subagents4 (chosen)", "Running2"]);
    expect(rows()).toHaveLength(4);
    expect(commands()).toEqual([]);
  });

  it("stops one command, and offers no stop for one that can't be stopped", () => {
    show(fleet([], [JOBS[0]!, JOBS[1]!, { ...JOBS[2]!, canStop: false }]));
    openPill("commands");
    expect(named("Stop dev server")).toBeUndefined();
    click(named("Stop test watch"));
    expect(asked).toEqual([{ method: "POST", path: "/api/threads/chat/commands/j2/stop" }]);
  });

  it("says so when a command could not be stopped, and offers Stop again", async () => {
    show(fleet([], JOBS));
    openPill("commands");
    failing = true;
    click(named("Stop test watch"));
    await vi.waitFor(() => expect(sent).toContainEqual({ type: "error", message: expect.any(String), threadId: "chat" }));
    failing = false;
    asked.length = 0;
    await vi.waitFor(() => {
      click(named("Stop test watch"));
      expect(asked).toContainEqual({ method: "POST", path: "/api/threads/chat/commands/j2/stop" });
    });
  });

  it("opens a command's output under its row and keeps reading it while it is open", async () => {
    outputs.j2 = { text: "1 passed\n", truncated: false };
    show(fleet([], JOBS));
    openPill("commands");
    expect(asked).toEqual([]);
    const row = host.querySelector('[data-started-command="j2"]')!;
    click(row.querySelector("button"));
    const output = () => row.querySelector("[data-command-output]")?.textContent;
    await vi.waitFor(() => expect(output()).toBe("$ pnpm test --watch1 passed"));
    outputs.j2 = { text: "1 passed\n2 passed\n", truncated: true };
    await vi.waitFor(() => expect(output()).toBe("$ pnpm test --watchEarlier output isn't shown1 passed\n2 passed"), { timeout: 3000 });
    click(row.querySelector("button"));
    expect(row.querySelector("[data-command-output]")).toBeNull();
    const reads = asked.length;
    await new Promise((resolve) => setTimeout(resolve, 1200));
    expect(asked).toHaveLength(reads);
  });

  it("shows a finished command's output at once when it is opened again, and asks nothing", async () => {
    outputs.j1 = { text: "installed\n", truncated: false, state: "done" };
    const shell = document.body.appendChild(document.createElement("div"));
    const again = createRoot(shell);
    const draw = (shown: boolean) => flushSync(() => again.render(shown ? createElement(BotEditorStore, { value: storeOf(initialState), children: createElement(CommandsTab, { threadId: "chat", commands: [JOBS[0]!], read: new Map([["j1", "done" as const]]), onRead: () => {}, now: 5 }) }) : null));
    const unfold = () => click(shell.querySelector("[data-fold-show]"));
    draw(true);
    unfold();
    await vi.waitFor(() => expect(shell.textContent).toContain("installed"));
    const reads = asked.length;
    draw(false);
    draw(true);
    unfold();
    expect(shell.textContent).toContain("installed");
    await new Promise((resolve) => setTimeout(resolve, 80));
    expect(asked).toHaveLength(reads);
    flushSync(() => again.unmount());
    shell.remove();
  });

  it("says it couldn't load a command's output, and loads it on Try again", async () => {
    show(fleet([], JOBS));
    openPill("commands");
    failing = true;
    const row = host.querySelector('[data-started-command="j2"]')!;
    click(row.querySelector("button"));
    await vi.waitFor(() => expect(row.querySelector("[role=alert]")).not.toBeNull());
    failing = false;
    outputs.j2 = { text: "1 passed\n", truncated: false };
    click(row.querySelector("[role=alert] + button"));
    await vi.waitFor(() => expect(row.textContent).toContain("1 passed"));
  });

  it("keeps the output it has when a later read fails, says so, and offers Try again", async () => {
    outputs.j2 = { text: "1 passed\n", truncated: false };
    show(fleet([], JOBS));
    openPill("commands");
    const row = host.querySelector('[data-started-command="j2"]')!;
    click(row.querySelector("button"));
    await vi.waitFor(() => expect(row.textContent).toContain("1 passed"));
    failing = true;
    await vi.waitFor(() => expect(row.querySelector("[role=alert]")).not.toBeNull(), { timeout: 5000 });
    expect(row.textContent).toContain("1 passed");
    failing = false;
    click(row.querySelector("[role=alert] + button"));
    await vi.waitFor(() => expect(row.querySelector("[role=alert]")).toBeNull());
  });

  it("says so when a command has printed nothing yet, and when its output is gone", async () => {
    outputs.j2 = { text: "", truncated: false };
    show(fleet([], JOBS));
    openPill("commands");
    for (const id of ["j2", "j3"]) click(host.querySelector(`[data-started-command="${id}"] button`));
    await vi.waitFor(() => expect(host.querySelector('[data-command-output="j2"]')!.textContent).toBe("$ pnpm test --watchNo output yet"));
    await vi.waitFor(() => expect(host.querySelector('[data-command-output="j3"]')!.textContent).toBe("$ pnpm devThe output isn't there anymore"));
  });

  it("shows the commands alone when only they run, and goes when the last one ends", async () => {
    const all = ["tests", "port", "port checks", "review"];
    show(fleet(all, JOBS));
    expect(pill()!.textContent).toBe("Running2");
    openPill("commands");
    expect(tabs()).toEqual([]);
    expect(commands()).toHaveLength(2);
    show(fleet(all, JOBS.map((job) => ({ ...job, state: "done" as const }))));
    await vi.waitFor(() => expect(card()).toBeNull());
    await vi.waitFor(() => expect(pill()).toBeNull());
  });

  it("keeps a command whose output is being read when it ends, until its output is closed", async () => {
    const all = ["tests", "port", "port checks", "review"];
    outputs.j2 = { text: "1 passed\n", truncated: false };
    show(fleet(all, JOBS));
    openPill("commands");
    const row = () => host.querySelector('[data-started-command="j2"]');
    click(row()!.querySelector("button"));
    await vi.waitFor(() => expect(row()!.textContent).toContain("1 passed"));
    outputs.j2 = { text: "1 passed\n3 failed\n", truncated: false };
    show(fleet(all, JOBS.map((job) => ({ ...job, state: "done" as const }))));
    await vi.waitFor(() => expect(row()!.textContent).toContain("3 failed"));
    expect(card()!.querySelector("[data-started-tab]")!.textContent).toBe("Running");
    click(row()!.querySelector("button"));
    await vi.waitFor(() => expect(card()).toBeNull());
  });
});

describe("work for another bot, and the same counts in the strip and the list", () => {
  const made = () => botWork(1_800_000_000_000).bots;
  const openStrip = () => { if (!card()) openPill(); };

  it("lists every open job for another bot with that bot's name, and stops only the one pressed", async () => {
    show(made(), "otto-chat");
    openStrip();
    const jobs = [...host.querySelectorAll<HTMLElement>("[data-bot-job]")];
    expect(jobs.map((row) => `${row.querySelector("button")!.textContent}: ${row.dataset.state}`)).toEqual([
      "Read the release notesJuno: waiting",
      "Rename the holiday photosJuno: offline",
      "Check the links on the start pageJuno: working",
      "Check the links on the price pageJuno: working",
      "Book a room for ThursdayJuno: needs-answer",
      "Clear out the old draftsJuno: needs-ok",
      "Translate the welcome pageJuno: working",
    ]);
    click(named("Stop Check the links on the price page"));
    expect(asked).toEqual([{ method: "POST", path: "/api/bots/otto/bot-jobs/job-4/stop" }]);
    expect(sent.filter((action) => action.type === "interrupt")).toEqual([]);
    show(made().map((bot) => bot.id === "otto" ? { ...bot, tasks: bot.tasks!.map((task) => task.threadId === "otto-chat" ? { ...task, botJobs: task.botJobs!.filter((job) => job.id !== "job-4") } : task) } : bot), "otto-chat");
    expect(host.querySelector('[data-bot-job="job-4"]')).toBeNull();
    expect(host.querySelectorAll("[data-bot-job]")).toHaveLength(6);
  });

  it("opens the conversation with the other bot from a job's row", () => {
    show(made(), "otto-chat");
    openStrip();
    click(host.querySelector('[data-bot-job="job-5"] button'));
    expect(sent).toContainEqual({ type: "openDm", botId: "otto", withBotId: "juno", at: { jobId: "job-5" } });
  });

  it("counts the same finished subagents at every level in the strip and in the bot's list", async () => {
    const bots = made();
    show(bots, "otto-chat", bots[0]);
    openStrip();
    const panel = host.querySelector("aside")!;
    const toPress = "[data-fold-show], [data-fold-more], [data-branch-toggle][aria-expanded=false]";
    const looks = (button: Element | null) => button && `${button.textContent} ${button.getAttribute("aria-expanded")}`;
    const everyRow = async (within: ParentNode) => {
      for (let next = within.querySelector(toPress); next; next = within.querySelector(toPress)) {
        const pressed = next, before = looks(pressed);
        click(pressed);
        await vi.waitFor(() => expect(within.querySelector(toPress) === pressed && looks(pressed) === before).toBe(false), { timeout: 3000 });
      }
      return [...within.querySelectorAll<HTMLElement>("[data-tree-row]")].map((row) => `${row.dataset.depth}:${row.dataset.treeRow}`).sort();
    };
    const ofTheChat = '[data-fold-show="otto-chat"]';
    expect(panel.querySelector(ofTheChat)!.textContent).toBe("Show 11 finished");
    expect(card()!.querySelector(ofTheChat)!.textContent).toBe("Show 11 finished");
    const inStrip = (await everyRow(card()!)).map((row) => row.replace(/^(\d+)/, (depth) => String(Number(depth) + 1)));
    const inList = await everyRow(panel);
    expect(inList).toHaveLength(24);
    expect(inStrip.sort()).toEqual(inList);
  });
});
