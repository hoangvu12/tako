// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vite-plus/test";
import { DESKTOP, engine, makeBot, PINNED_TO_CLOUD } from "@/testing/computer-panel";
import type { Action, AppState, Bot } from "@/state/store";

const fixture = vi.hoisted(() => ({
  container: "missing" as string,
  configured: true,
  imageMatches: true,
  posts: [] as string[],
  actions: [] as Action[],
  shared: false,
  screenStopped: false,
  looks: 0,
  owner: true,
  instancesLoaded: true,
  provisionGate: null as Promise<void> | null,
  outdated: false,
  updating: false,
  daemonUp: false,
  screenshotGate: null as Promise<void> | null,
  unreachable: false,
}));
vi.mock("@/components/organisms/app-frame/DesktopCapabilities", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/components/organisms/app-frame/DesktopCapabilities")>(),
  useDesktopCapabilities: () => DESKTOP,
}));
vi.mock("@/lib/use-owner-or-admin", () => ({ useOwnerOrAdmin: () => fixture.owner }));
vi.mock("./LiveDesktop", async () => {
  const { useEffect } = await import("react");
  return { LiveDesktop: (props: { expanded: boolean; wake?: boolean; onUnreachable: () => void }) => {
    useEffect(() => { if (fixture.unreachable) props.onUnreachable(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
    return createElement("div", { "data-live-screen": "", "data-expanded": String(props.expanded), "data-wake": String(Boolean(props.wake)) });
  } };
});
vi.mock("@/state/store", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/state/store")>(),
  api: async (path: string, init?: RequestInit) => {
    if (init?.method === "POST") fixture.posts.push(path.split("?")[0]!);
    if (path.startsWith("/api/bots/scout/computer/provision")) {
      await fixture.provisionGate;
      fixture.container = "running";
      fixture.screenStopped = false;
      return { surface: "cloud", backend: "vps", configured: true, ready: true, container: "running" };
    }
    if (path.startsWith("/api/bots/scout/computer/screenshot")) { await fixture.screenshotGate; return { png: "FRAME", format: "jpeg" }; }
    if (path.startsWith("/api/bots/scout/computer/control")) return { held: false, helpReason: null };
    if (path.startsWith("/api/bots/scout/computer?")) {
      fixture.looks++;
      return { surface: "cloud", backend: "vps", configured: fixture.configured, ready: fixture.container === "running" && fixture.imageMatches && !fixture.screenStopped,
        ...(fixture.screenStopped ? { state: "stopped", viewerKey: "unallocated" } : {}),
        ...(fixture.shared ? { sharedComputer: { id: "shared", name: "Shared desktop" } } : {}),
        container: fixture.container, managed: fixture.container !== "missing", imageMatches: fixture.imageMatches, problem: "Fixture desktop is not running",
        ...(fixture.outdated ? { outdated: true } : {}), ...(fixture.updating ? { updating: true } : {}), ...(fixture.daemonUp ? { daemonUp: true } : {}) };
    }
    return {};
  },
}));

const { ComputerPanel } = await import("./ComputerPanel");
const { forgetAnswers } = await import("@/state/server-data/kept-answers");
const { publishLiveFrame } = await import("@/lib/live-events");
const { forgetComputerWakes } = await import("./computer-wake");
const { BotEditorStore, initialState } = await import("@/state/store");

let root: Root | null = null;
const value = (): Parameters<typeof BotEditorStore>[0]["value"] => ({
  state: { ...initialState, hydrated: fixture.instancesLoaded ? true : undefined, instances: fixture.instancesLoaded ? [engine] : [], config: { vps: { configured: true } } as AppState["config"] } as AppState,
  dispatch: (action) => { fixture.actions.push(action); },
  flushBotPatches: async () => null,
  refreshInstances: async () => {},
  refreshModels: async () => {},
});
const settle = async () => {
  for (let i = 0; i < 20; i++) await new Promise((resolve) => setTimeout(resolve, 0));
};
const open = async (bot: Bot, onReport?: (report: { detail: string | null }) => void) => {
  if (!root) {
    const container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
  }
  flushSync(() => root!.render(createElement(BotEditorStore, { value: value(), children: createElement(ComputerPanel, { bot, onReport }) })));
  await settle();
};
const text = () => document.body.textContent ?? "";
const spinning = () => document.querySelector(".animate-spin") !== null;

beforeAll(() => {
  vi.stubGlobal("fetch", vi.fn(async () => new Response("{}")));
  vi.stubGlobal("takoDesktop", undefined);
});
afterEach(() => {
  root?.unmount();
  root = null;
  document.body.innerHTML = "";
  fixture.posts.length = 0;
  fixture.actions.length = 0;
  fixture.shared = false;
  fixture.screenStopped = false;
  fixture.container = "missing";
  fixture.configured = true;
  fixture.imageMatches = true;
  fixture.looks = 0;
  fixture.instancesLoaded = true;
  fixture.owner = true;
  fixture.provisionGate = null;
  fixture.outdated = false;
  fixture.updating = false;
  fixture.daemonUp = false;
  fixture.screenshotGate = null;
  fixture.unreachable = false;
  forgetAnswers();
  forgetComputerWakes();
  vi.useRealTimers();
});

describe("VPS computer preparation", () => {
  it("does not create a missing computer just because an Auto screen panel opens", async () => {
    await open(makeBot());
    expect(fixture.posts).toEqual([]);
    expect(document.querySelector("[data-live-screen]")).toBeNull();
  });

  it("offers only Wake for a bot with no computer yet, and Wake creates it", async () => {
    fixture.daemonUp = true;
    let report: { detail: string | null } | null = null;
    await open(makeBot({ tasks: PINNED_TO_CLOUD }), (next) => { report = next; });
    expect(text()).not.toContain("Fixture desktop is not running");
    expect(text()).not.toMatch(/start VPS automatically/i);
    expect(report!.detail).toBeNull();
    const wake = document.querySelector<HTMLButtonElement>("[data-panel-screen] button");
    expect(wake?.getAttribute("aria-label")).toBe("Wake computer");
    flushSync(() => wake!.click());
    await settle();
    expect(fixture.posts).toEqual(["/api/bots/scout/computer/provision"]);
  });

  it("leaves a stopped Auto computer asleep without a spinner or repeated polling", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    fixture.container = "stopped";
    await open(makeBot());
    const looks = fixture.looks;
    await vi.advanceTimersByTimeAsync(30_000);
    await settle();
    expect(fixture.looks).toBe(looks);
    expect(spinning()).toBe(false);
    expect(fixture.posts).toEqual([]);
  });

  it("shows a closed shared bot screen asleep while its container is running and wakes only on click", async () => {
    fixture.container = "running";
    fixture.shared = true;
    fixture.screenStopped = true;
    await open(makeBot());
    expect(document.querySelector("[data-inline-computer]")?.getAttribute("data-stage")).toBe("asleep");
    const wake = document.querySelector<HTMLButtonElement>("[data-panel-screen] button");
    expect(wake?.getAttribute("aria-label")).toBe("Wake computer");
    expect(wake?.disabled).toBe(false);
    expect(spinning()).toBe(false);
    expect(document.querySelector("[data-live-screen]")).toBeNull();
    expect(fixture.looks).toBe(1);
    expect(fixture.posts).toEqual([]);
    flushSync(() => wake!.click());
    await settle();
    await expect.poll(() => document.querySelector("[data-live-screen]")).not.toBeNull();
    expect(document.querySelector("[data-live-screen]")?.getAttribute("data-expanded")).toBe("false");
    expect(fixture.posts).toEqual(["/api/bots/scout/computer/provision"]);
  });

  it("is the wake button while the engine inventory loads, and asks nothing of the server unclicked", async () => {
    fixture.instancesLoaded = false;
    await open(makeBot({ tasks: PINNED_TO_CLOUD }));
    expect(document.querySelector("[data-inline-computer]")?.getAttribute("data-stage")).toBe("asleep");
    expect(document.querySelector<HTMLButtonElement>("[data-panel-screen] button")?.disabled).toBe(false);
    expect(fixture.posts).toEqual([]);
    fixture.instancesLoaded = true;
    await open(makeBot({ tasks: PINNED_TO_CLOUD }));
    expect(document.querySelector<HTMLButtonElement>("[data-panel-screen] button")?.disabled).toBe(false);
    expect(fixture.posts).toEqual([]);
  });

  it("shows admin guidance instead of a false wake action for a member", async () => {
    fixture.owner = false;
    fixture.container = "stopped";
    await open(makeBot({ tasks: PINNED_TO_CLOUD }));
    const wake = document.querySelector<HTMLButtonElement>("[data-panel-screen] button");
    expect(wake?.disabled).toBe(true);
    expect(wake?.textContent).toContain("Ask an admin");
    expect(fixture.posts).toEqual([]);
  });

  it("resolves a running Auto target with one status request", async () => {
    fixture.container = "running";
    await open(makeBot());
    await expect.poll(() => document.querySelector("[data-live-screen]")).not.toBeNull();
    expect(fixture.looks).toBe(1);
    expect(fixture.posts).toEqual([]);
  });

  it("waits for an explicit inline click before preparing the selected VPS", async () => {
    await open(makeBot({ tasks: PINNED_TO_CLOUD }));
    expect(fixture.posts).toEqual([]);
    const wake = document.querySelector<HTMLButtonElement>("[data-panel-screen] button");
    expect(wake?.disabled).toBe(false);
    flushSync(() => wake!.click());
    await settle();
    expect(fixture.posts.filter((path) => path.endsWith("/provision"))).toHaveLength(1);
    await expect.poll(() => document.querySelector("[data-live-screen]")).not.toBeNull();
    expect(fixture.posts.filter((path) => path.endsWith("/control"))).toEqual([]);
  });

  it("asks for the live screen beside the wake, and keeps one waking picture until it paints", async () => {
    let finish!: () => void;
    fixture.provisionGate = new Promise((resolve) => { finish = resolve; });
    await open(makeBot({ tasks: PINNED_TO_CLOUD }));
    flushSync(() => document.querySelector<HTMLButtonElement>("[data-panel-screen] button")!.click());
    await settle();
    await expect.poll(() => document.querySelector("[data-live-screen]")?.getAttribute("data-wake")).toBe("true");
    const waking = document.querySelector("[data-computer-waking]");
    expect(waking).not.toBeNull();
    finish();
    await expect.poll(() => fixture.container).toBe("running");
    await settle();
    expect(document.querySelectorAll("[data-live-screen]")).toHaveLength(1);
    expect(document.querySelector("[data-computer-waking]")).toBe(waking);
  });

  it("a wake shows the bot waking up in a screen-shaped frame, never a connecting line", async () => {
    let finish!: () => void;
    fixture.provisionGate = new Promise((resolve) => { finish = resolve; });
    await open(makeBot({ tasks: PINNED_TO_CLOUD }));
    const frame = document.querySelector<HTMLElement>("[data-panel-screen]")!;
    expect(frame.style.aspectRatio).toMatch(/^1\.6\b/);
    flushSync(() => frame.querySelector<HTMLButtonElement>("button")!.click());
    await settle();
    const waking = document.querySelector("[data-computer-waking]");
    expect(waking?.getAttribute("role")).toBe("status");
    expect(waking?.querySelector("[data-waking-mascot]")).not.toBeNull();
    expect(waking?.textContent).toBe("Scout is waking up");
    expect(document.querySelector("[data-asleep-mascot]")).toBeNull();
    expect(text()).not.toMatch(/connecting/i);
    finish();
    await expect.poll(() => document.querySelector("[data-live-screen]")).not.toBeNull();
  });

  it("wakes a stopped Auto computer inline without selecting a different destination", async () => {
    fixture.container = "stopped";
    await open(makeBot());
    expect(fixture.posts).toEqual([]);
    flushSync(() => document.querySelector<HTMLButtonElement>("[data-panel-screen] button")!.click());
    await settle();
    expect(fixture.posts.filter((path) => path.endsWith("/provision"))).toHaveLength(1);
    expect(document.querySelector("[data-live-screen]")).not.toBeNull();
  });

  it("does not provision before the VPS is configured", async () => {
    fixture.configured = false;
    await open(makeBot({ tasks: PINNED_TO_CLOUD }));
    expect(fixture.posts).toEqual([]);
    expect(document.querySelector("[data-live-screen]")).toBeNull();
  });

  it("never replaces an incompatible existing computer on its own", async () => {
    fixture.container = "running";
    fixture.imageMatches = false;
    await open(makeBot({ tasks: PINNED_TO_CLOUD }));
    expect(fixture.posts).toEqual([]);
    expect(document.querySelector("[data-live-screen]")).toBeNull();
  });

  it("an older computer that updates itself just looks asleep, and its wake simply wakes it", async () => {
    fixture.container = "stopped";
    fixture.imageMatches = false;
    fixture.outdated = true;
    let release!: () => void;
    fixture.provisionGate = new Promise<void>((resolve) => { release = resolve; });
    const reports: Array<{ detail: string | null }> = [];
    await open(makeBot({ tasks: PINNED_TO_CLOUD }), (report) => reports.push(report));
    expect(text()).not.toMatch(/Update ready|Fixture desktop|version|managed/);
    expect(document.querySelector("[data-panel-problem]")).toBeNull();
    expect(reports.at(-1)?.detail ?? null).toBeNull();
    flushSync(() => document.querySelector<HTMLButtonElement>("[data-panel-screen] button")!.click());
    await settle();
    expect(text()).not.toContain("Updating Scout's computer…");
    expect(text()).toContain("Scout is waking up");
    expect(fixture.posts).toEqual(["/api/bots/scout/computer/provision"]);
    release();
    await settle();
  });

  it("shows a background update as one short line with no button or detail", async () => {
    fixture.container = "missing";
    fixture.imageMatches = false;
    fixture.updating = true;
    await open(makeBot({ tasks: PINNED_TO_CLOUD }));
    expect(text()).toContain("Updating Scout's computer…");
    expect(document.querySelector("[data-panel-problem]")).toBeNull();
    expect(fixture.posts).toEqual([]);
  });

  it("replaces an incompatible inline desktop on its home volume with one small update button, in plain words", async () => {
    fixture.container = "running";
    fixture.imageMatches = false;
    const reports: Array<{ detail: string | null }> = [];
    await open(makeBot({ tasks: PINNED_TO_CLOUD }), (report) => reports.push(report));
    expect(text()).not.toContain("Fixture desktop");
    expect(reports.at(-1)?.detail ?? null).toBeNull();
    const frame = document.querySelector<HTMLButtonElement>("[data-panel-screen] button");
    expect(frame?.textContent).toContain("Update ready");
    expect(document.querySelector("[data-panel-problem]")?.textContent).toBe("Update");
    const fix = document.querySelector<HTMLButtonElement>('[data-panel-action="fix"]');
    expect(fix?.textContent).toBe("Update");
    flushSync(() => fix!.click());
    await settle();
    expect(fixture.posts).toEqual(["/api/bots/scout/computer/remove", "/api/bots/scout/computer/provision"]);
    expect(fixture.actions.some((action) => action.type === "toggleAppSettings")).toBe(false);
  });

  it("opens settings for a shared incompatible desktop without changing it", async () => {
    fixture.container = "running";
    fixture.imageMatches = false;
    fixture.shared = true;
    const external = vi.spyOn(window, "open").mockImplementation(() => null);
    try {
      await open(makeBot({ tasks: PINNED_TO_CLOUD }));
      const settings = document.querySelector<HTMLButtonElement>("[data-panel-screen] button");
      expect(settings?.textContent).toContain("Update ready");
      expect(document.querySelector('[data-panel-action="fix"]')?.textContent).toBe("Open settings");
      flushSync(() => settings!.click());
      await settle();
      expect(fixture.actions).toContainEqual({ type: "toggleAppSettings", open: true, section: "computer" });
      expect(fixture.posts).toEqual([]);
      expect(external).not.toHaveBeenCalled();
    } finally { external.mockRestore(); }
  });

  it("keeps a conversation-only cloud pin read-only while the bot chats", async () => {
    fixture.container = "stopped";
    await open(makeBot({ busy: true, tasks: [{ threadId: "thread", title: "Thread", createdAt: 1, surface: "cloud", surfaceAuto: true }] } as Partial<Bot>));
    expect(fixture.posts).toEqual([]);
    expect(spinning()).toBe(false);
  });

  it("keeps waking while the panel is away, and shows the wake again when it comes back", async () => {
    let finish!: () => void;
    fixture.provisionGate = new Promise((resolve) => { finish = resolve; });
    await open(makeBot({ tasks: PINNED_TO_CLOUD }));
    flushSync(() => document.querySelector<HTMLButtonElement>("[data-panel-screen] button")!.click());
    await settle();
    expect(document.querySelector("[data-computer-waking]")).not.toBeNull();
    root!.unmount();
    root = null;
    document.body.innerHTML = "";
    await settle();
    await open(makeBot({ tasks: PINNED_TO_CLOUD }));
    expect(document.querySelector("[data-inline-computer]")?.getAttribute("data-stage")).toBe("loading");
    expect(document.querySelector("[data-computer-waking]")).not.toBeNull();
    expect(document.querySelector("[data-asleep-mascot]")).toBeNull();
    finish();
    await expect.poll(() => document.querySelector("[data-live-screen]")).not.toBeNull();
    expect(fixture.posts.filter((path) => path.endsWith("/provision"))).toHaveLength(1);
  });

  it("an awake computer whose live screen dropped shows its picture coming, never asleep", async () => {
    fixture.container = "running";
    fixture.unreachable = true;
    let picture!: () => void;
    fixture.screenshotGate = new Promise((resolve) => { picture = resolve; });
    await open(makeBot({ tasks: PINNED_TO_CLOUD }));
    await expect.poll(() => document.querySelector("[data-live-screen]")).toBeNull();
    expect(document.querySelector("[data-inline-computer]")?.getAttribute("data-stage")).toBe("loading");
    expect(document.querySelector("[data-asleep-mascot]")).toBeNull();
    picture();
    await expect.poll(() => document.querySelector("[data-inline-computer]")?.getAttribute("data-stage")).toBe("screen");
  });

  const close = () => { root!.unmount(); root = null; document.body.innerHTML = ""; };
  const openAtOnce = (bot: Bot) => {
    root = createRoot(document.body.appendChild(document.createElement("div")));
    flushSync(() => root!.render(createElement(BotEditorStore, { value: value(), children: createElement(ComputerPanel, { bot }) })));
  };
  const stage = () => document.querySelector("[data-inline-computer]")?.getAttribute("data-stage");

  it("opened again, shows an awake computer as awake from its first moment and asks nothing", async () => {
    fixture.container = "running";
    await open(makeBot({ tasks: PINNED_TO_CLOUD }));
    await expect.poll(() => document.querySelector("[data-live-screen]")).not.toBeNull();
    close();
    openAtOnce(makeBot({ tasks: PINNED_TO_CLOUD }));
    expect(document.querySelector("[data-live-screen]")).not.toBeNull();
    expect(document.querySelector("[data-asleep-mascot]")).toBeNull();
    await settle();
    expect(fixture.looks).toBe(1);
  });

  it("asks again when the computer fell asleep while its view was closed", async () => {
    fixture.container = "running";
    await open(makeBot({ tasks: PINNED_TO_CLOUD }));
    close();
    fixture.container = "stopped";
    publishLiveFrame({ kind: "computer-state", botId: "scout", resourceKey: "computer:vps:main:scout", state: "stopped" });
    openAtOnce(makeBot({ tasks: PINNED_TO_CLOUD }));
    await expect.poll(stage).toBe("asleep");
    expect(fixture.looks).toBe(2);
  });

  it("never shows the computer of another section after the bot moved, then shows its own, also when both answers are the same", async () => {
    fixture.container = "running";
    await open(makeBot({ tasks: PINNED_TO_CLOUD, section: "Home" }));
    await expect.poll(() => document.querySelector("[data-live-screen]")).not.toBeNull();
    flushSync(() => root!.render(createElement(BotEditorStore, { value: value(), children: createElement(ComputerPanel, { bot: makeBot({ tasks: PINNED_TO_CLOUD, section: "Work" }) }) })));
    expect(document.querySelector("[data-live-screen]")).toBeNull();
    await expect.poll(() => document.querySelector("[data-live-screen]")).not.toBeNull();
    expect(fixture.looks).toBe(2);
  });

  it("drops the words of a failed wake once the computer is awake", async () => {
    fixture.container = "stopped";
    let fail!: () => void;
    fixture.provisionGate = new Promise((_, reject) => { fail = () => reject(new Error("The computer did not start.")); });
    let report: { detail: string | null } | null = null;
    await open(makeBot({ tasks: PINNED_TO_CLOUD }), (next) => { report = next; });
    flushSync(() => document.querySelector<HTMLButtonElement>("[data-panel-screen] button")!.click());
    fail();
    await settle();
    expect(report!.detail).toBe("The computer did not start.");
    fixture.container = "running";
    publishLiveFrame({ kind: "computer-state", botId: "scout", resourceKey: "computer:vps:main:scout", state: "ready" });
    await expect.poll(() => report!.detail).toBeNull();
  });

  it("asks again once an edit of the bot is saved, since the computer depends on it", async () => {
    let saved!: () => void;
    const saving = new Promise<Bot>((resolve) => { saved = () => resolve(makeBot()); });
    root = createRoot(document.body.appendChild(document.createElement("div")));
    fixture.container = "running";
    flushSync(() => root!.render(createElement(BotEditorStore, { value: { ...value(), flushBotPatches: () => saving }, children: createElement(ComputerPanel, { bot: makeBot({ tasks: PINNED_TO_CLOUD }) }) })));
    await expect.poll(() => document.querySelector("[data-live-screen]")).not.toBeNull();
    fixture.container = "stopped";
    saved();
    await expect.poll(stage).toBe("asleep");
  });

  it("on the phone, a computer view that comes back starts on its last picture while the next one is on its way", async () => {
    document.documentElement.dataset.mobileApp = "ios";
    try {
      fixture.container = "running";
      fixture.unreachable = true;
      await open(makeBot({ tasks: PINNED_TO_CLOUD }));
      await expect.poll(() => document.querySelector("[data-inline-computer] img")?.getAttribute("src")).toBe("data:image/jpeg;base64,FRAME");
      root!.unmount();
      root = null;
      document.body.innerHTML = "";
      fixture.screenshotGate = new Promise(() => {});
      await open(makeBot({ tasks: PINNED_TO_CLOUD }));
      await expect.poll(() => document.querySelector("[data-inline-computer]")?.getAttribute("data-stage")).toBe("screen");
      expect(document.querySelector("[data-inline-computer] img")?.getAttribute("src")).toBe("data:image/jpeg;base64,FRAME");
      expect(document.querySelector("[data-computer-waking]")).toBeNull();
    } finally {
      delete document.documentElement.dataset.mobileApp;
    }
  });

  it("a wake asked for on opening still wakes a computer that fell asleep while its view was closed", async () => {
    const { queueComputerWake } = await import("./computer-wake-queue");
    fixture.container = "running";
    await open(makeBot({ tasks: PINNED_TO_CLOUD }));
    close();
    fixture.container = "stopped";
    publishLiveFrame({ kind: "computer-state", botId: "scout", resourceKey: "computer:vps:main:scout", state: "stopped" });
    queueComputerWake("scout");
    openAtOnce(makeBot({ tasks: PINNED_TO_CLOUD }));
    await expect.poll(() => fixture.posts).toContain("/api/bots/scout/computer/provision");
  });
});
