// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { setLocale } from "@/lib/i18n";
import { bringRunNow, resetBringRunForTests } from "@/lib/first-run-import";
import { forgetAnswers } from "@/state/server-data/kept-answers";
import { GROK_EXPORT_FORMAT } from "../../../../../../packages/shared/grok-import";
import type { SetupDetection } from "../../../../../../packages/shared/setup-import";

const f = vi.hoisted(() => ({ state: {} as Record<string, unknown>, dispatch: vi.fn(), api: vi.fn(), found: {} as SetupDetection, detect: vi.fn(), apply: vi.fn() }));
vi.mock("@/state/store", async (original) => ({ ...await original<typeof import("@/state/store")>(), useStore: () => ({ state: f.state, dispatch: f.dispatch }), api: f.api }));
vi.mock("@/state/api", async (original) => ({ ...await original<typeof import("@/state/api")>(), api: f.api }));
vi.mock("@/components/atoms/Avatar", () => ({ BotAvatar: () => null, TakoAvatar: () => null }));
const { ImportSettings } = await import("./ImportSettings");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const milo = { id: "milo", name: "Tako", defaultBot: {}, messages: [] };
const molty = { source: "openclaw", app: "OpenClaw", where: "~/.openclaw", channels: [], unreadable: [], bots: [{
  name: "Molty", title: "", description: "", instructions: "Be helpful.", memories: ["Sam's sister is Ana."], userFacts: [], skills: [], routines: [], apps: [],
}] };
const grokFile = { name: "grok-bot-export-drew.json", modifiedAt: 1, text: JSON.stringify({ format: GROK_EXPORT_FORMAT, bots: [{ name: "Drew", instructions: "Hi." }] }) };
const SETUP: SetupDetection = { memory: [{ source: "claudeCode", files: 1, notes: 2 }] };

let host: HTMLDivElement, root: Root;
const button = (label: string) => [...host.querySelectorAll("button")].find((node) => node.textContent === label);
const settle = async () => { for (let i = 0; i < 8; i++) await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); }); };
async function show(options: { local?: boolean; detection?: SetupDetection } = {}) {
  if (options.local !== false) vi.stubGlobal("takoDesktop", { app: { ownPage: true } });
  f.found = options.detection ?? SETUP;
  await act(async () => root.render(createElement(ImportSettings)));
  await settle();
}
async function openAgain() {
  await act(async () => root.unmount());
  root = createRoot(host);
  await act(async () => root.render(createElement(ImportSettings)));
}
const asked = (path: string) => f.api.mock.calls.filter(([one, init]) => one === path && (init?.method ?? "GET") === "GET").length;

beforeEach(() => {
  setLocale("en");
  resetBringRunForTests();
  forgetAnswers();
  f.detect.mockReset().mockImplementation(async () => f.found);
  f.apply.mockReset().mockResolvedValue({ memory: { added: 2, sources: ["claudeCode"], failed: false } });
  f.state = { bots: [milo], config: { profile: {} } };
  f.dispatch = vi.fn();
  f.api.mockReset();
  f.api.mockImplementation(async (path: string, init?: { body?: string; method?: string }) => {
    if (path === "/api/setup-import") return init?.method === "POST" ? f.apply(JSON.parse(init.body!)) : f.detect();
    if (path === "/api/setup-import/bots") return { apps: [molty] };
    if (path.startsWith("/api/setup-import/grok")) return { files: [grokFile], bots: ["Drew", "Eggbot"] };
    if (path === "/api/mcp/servers") return { servers: [], own: [] };
    if (path.startsWith("/api/teams/import")) return { bots: [{ id: `id-${JSON.parse(init!.body!).package.name}`, name: JSON.parse(init!.body!).package.name }], routines: [] };
    return {};
  });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  vi.useRealTimers();
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

describe("Settings → bring in from other apps", () => {
  it("lists everything this computer holds, Grok bot's saved files included, with the prompt for AIs online folded below", async () => {
    await show();
    expect(f.api.mock.calls.map(([path]) => path), "Settings may read Downloads, unlike the first run").toContain("/api/setup-import/grok");
    expect(host.querySelector("[data-bring-hero]"), "nothing here is really used: no memory source").toBeNull();
    expect([...host.querySelectorAll("[data-bring-find]")].map((row) => row.getAttribute("data-bring-find")).sort(), "everything is reachable here")
      .toEqual(["bots:grok-bot", "bots:openclaw", "setup:claudeCode"]);
    expect(host.querySelector('[data-bring-import="bots:openclaw"]')?.getAttribute("aria-label")).toBe("Import from OpenClaw");
    const online = host.querySelector<HTMLButtonElement>("[data-bring-online]")!;
    expect(online.textContent, "below what is here, the prompt is one quiet line").toBe("From Grok bot, ChatGPT, Claude or Gemini");
    expect(online.getAttribute("aria-expanded")).toBe("false");
    await act(async () => { online.click(); });
    expect(online.getAttribute("aria-expanded")).toBe("true");
    expect(button("Copy the prompt")).toBeTruthy();
    expect(host.querySelector("[data-bring-grok]")?.textContent, "a Grok bot bot with nothing saved yet goes through the prompt").toContain("Eggbot in Grok bot");
  });

  it("brings one app in on its own Bring in, says how it went on the page, and marks it imported", async () => {
    await show();
    await act(async () => { host.querySelector<HTMLButtonElement>('[data-bring-import="bots:openclaw"]')!.click(); });
    await settle();
    expect(f.apply, "only that app's things").not.toHaveBeenCalled();
    const imported = f.api.mock.calls.filter(([path]) => String(path).startsWith("/api/teams/import")).map(([, init]) => JSON.parse(init.body).package.name);
    expect(imported).toEqual(["Molty"]);
    expect(host.querySelector("[data-bring-run]")?.textContent).toBe("Your bots now know 1 thing about you. Also brought in 1 bot.");
    expect(host.querySelector('[data-bring-find="bots:openclaw"]')?.getAttribute("data-bring-state")).toBe("done");
    expect(host.querySelector('[data-bring-import="bots:openclaw"]'), "no second import of the same").toBeNull();
    await act(async () => { host.querySelector<HTMLButtonElement>('[data-bring-import="setup:claudeCode"]')!.click(); });
    await settle();
    expect(f.apply).toHaveBeenCalledWith({ sources: ["claudeCode"], memory: true, memoryBot: milo.id });
    expect(host.querySelector('[data-bring-find="setup:claudeCode"]')?.getAttribute("data-bring-state")).toBe("done");
  });

  it("leads with the app really used, its memory always coming, and its own confirmation", async () => {
    const detection: SetupDetection = { memory: [{ source: "claudeCode", files: 4, notes: 30, topics: { preferences: true, aboutYou: true, workStyle: false, projects: 0 } }],
      usage: { claudeCode: 14 } };
    await show({ detection });
    const hero = host.querySelector("[data-bring-hero]")!;
    expect(hero.getAttribute("data-bring-find")).toBe("setup:claudeCode");
    expect(hero.textContent).toContain("It's learned your preferences and who you are.");
    f.apply.mockResolvedValueOnce({ memory: { added: 30, sources: ["claudeCode"], failed: false } });
    await act(async () => { hero.querySelector<HTMLButtonElement>("[data-bring-import]")!.click(); });
    await settle();
    expect(f.apply).toHaveBeenCalledWith({ sources: ["claudeCode"], memory: true, memoryBot: milo.id });
    expect(host.querySelector("[data-bring-said]")?.textContent).toBe("Done. Your bots now know 30 things about you.");
  });

  it("says at the app that leads when it couldn't come in, and leaves its button to try again", async () => {
    await show({ detection: { memory: [{ source: "claudeCode", files: 4, notes: 30 }], usage: { claudeCode: 14 } } });
    f.apply.mockRejectedValueOnce(new Error("offline"));
    const bringIt = () => act(async () => { host.querySelector<HTMLButtonElement>('[data-bring-import="setup:claudeCode"]')!.click(); });
    await bringIt();
    await settle();
    expect(host.textContent).toContain("Some of it couldn't come in.");
    await bringIt();
    await settle();
    expect(host.textContent).not.toContain("Some of it couldn't come in.");
    expect(host.textContent).toContain("Done. Your bots now know 2 things about you.");
  });

  it("forgets a bringing in that finished before the page opened", async () => {
    await show();
    await act(async () => { host.querySelector<HTMLButtonElement>('[data-bring-import="setup:claudeCode"]')!.click(); });
    await settle();
    expect(bringRunNow().kind).toBe("done");
    await act(async () => root.unmount());
    root = createRoot(host);
    await show();
    expect(bringRunNow().kind).toBe("idle");
    expect(host.querySelector('[data-bring-import="setup:claudeCode"]')).toBeTruthy();
  });

  it("lists the same at once when opened again and looks for nothing, and looks again after something came in", async () => {
    await show();
    await openAgain();
    expect(host.querySelector("[data-bring-looking]")).toBeNull();
    expect(host.querySelector('[data-bring-import="bots:openclaw"]')).toBeTruthy();
    await settle();
    expect(["/api/setup-import", "/api/setup-import/bots", "/api/setup-import/grok", "/api/mcp/servers"].map(asked)).toEqual([1, 1, 1, 1]);
    await act(async () => { host.querySelector<HTMLButtonElement>('[data-bring-import="setup:claudeCode"]')!.click(); });
    await settle();
    expect(asked("/api/setup-import"), "the list stays as it is while the page is open").toBe(1);
    f.found = {};
    await openAgain();
    await settle();
    expect(asked("/api/setup-import")).toBe(2);
    expect(host.querySelector('[data-bring-find="setup:claudeCode"]')).toBeNull();
  });

  it("records the bring card as seen once something came in, keeping the hints already saved", async () => {
    f.state = { ...f.state, config: { profile: {}, onboarding: { hintsSeen: ["met-chief"] } } };
    await show();
    await act(async () => { host.querySelector<HTMLButtonElement>('[data-bring-import="setup:claudeCode"]')!.click(); });
    await settle();
    expect(f.api).toHaveBeenCalledWith("/api/config", { method: "PUT", body: JSON.stringify({ onboarding: { hintsSeen: ["met-chief", "bring-tools-v1"] } }) });
    expect(f.dispatch).toHaveBeenCalledWith(expect.objectContaining({ type: "configStatus" }));
  });

  it("says when it couldn't look, keeps what it did find, and looks again when asked", async () => {
    f.detect.mockRejectedValueOnce(new Error("offline"));
    await show();
    expect(host.querySelector('[role="alert"]')?.textContent).toContain("Couldn't look at all the apps on this computer.");
    expect(host.querySelector('[data-bring-import="bots:openclaw"]')).toBeTruthy();
    await act(async () => { button("Try again")!.click(); });
    await settle();
    expect(host.querySelector('[role="alert"]')).toBeNull();
    expect(host.querySelector('[data-bring-import="setup:claudeCode"]')).toBeTruthy();
  });

  it("keeps what it found and the line in place while it looks again, for the tool servers too", async () => {
    const answer = f.api.getMockImplementation()!;
    let isDown = true;
    f.api.mockImplementation(async (path: string, init?: object) => {
      if (isDown && path === "/api/mcp/servers") throw new Error("offline");
      return answer(path, init);
    });
    f.detect.mockRejectedValueOnce(new Error("offline"));
    await show();
    isDown = false;
    let arrive: (found: SetupDetection) => void = () => {};
    f.detect.mockImplementationOnce(() => new Promise((done) => { arrive = done; }));
    await act(async () => { button("Try again")!.click(); });
    await settle();
    expect(host.querySelector('[data-bring-import="bots:openclaw"]')).toBeTruthy();
    expect(button("Try again")!.getAttribute("aria-busy")).toBe("true");
    arrive(SETUP);
    await settle();
    expect(button("Try again")).toBeUndefined();
    expect(host.querySelector('[data-bring-import="setup:claudeCode"]')).toBeTruthy();
    expect(asked("/api/mcp/servers")).toBe(2);
  });

  it("lists what it has after four seconds when one look hangs, and adds the rest when it comes", async () => {
    vi.useFakeTimers();
    let arrive: (found: SetupDetection) => void = () => {};
    f.detect.mockImplementationOnce(() => new Promise((done) => { arrive = done; }));
    vi.stubGlobal("takoDesktop", { app: { ownPage: true } });
    const pass = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
    await act(async () => root.render(createElement(ImportSettings)));
    await pass(3_900);
    expect(host.querySelector("[data-bring-looking]")).not.toBeNull();
    await pass(200);
    expect(host.querySelector('[data-bring-import="bots:openclaw"]')).toBeTruthy();
    expect(button("Try again")).toBeTruthy();
    arrive(SETUP);
    await pass(50);
    expect(host.querySelector('[data-bring-import="setup:claudeCode"]')).toBeTruthy();
    expect(button("Try again")).toBeUndefined();
  });

  it("no longer offers what was just brought in when opened again, before the new look answers", async () => {
    await show();
    await act(async () => { host.querySelector<HTMLButtonElement>('[data-bring-import="setup:claudeCode"]')!.click(); });
    await settle();
    f.detect.mockImplementation(() => new Promise(() => {}));
    await openAgain();
    expect(host.querySelector('[data-bring-import="bots:openclaw"]')).toBeTruthy();
    expect(host.querySelector('[data-bring-find="setup:claudeCode"]')).toBeNull();
    await settle();
    expect(asked("/api/setup-import")).toBe(2);
  });

  it("says when the look for other apps' bots failed", async () => {
    const answer = f.api.getMockImplementation()!;
    f.api.mockImplementation(async (path: string, init?: { body?: string; method?: string }) => {
      if (path === "/api/setup-import/bots") throw new Error("offline");
      return answer(path, init);
    });
    await show();
    expect(host.querySelector('[role="alert"]')?.textContent).toContain("Couldn't look at all the apps on this computer.");
  });

  it("away from this computer's own desktop app, reads nothing here and offers the prompt straight away", async () => {
    await show({ local: false });
    expect(f.api.mock.calls.filter(([path]) => String(path).startsWith("/api/setup-import"))).toEqual([]);
    expect(host.querySelector("[data-bring-looking]")).toBeNull();
    expect(host.querySelector("[data-bring-find]")).toBeNull();
    expect(host.querySelector("[data-bring-prompt] pre")?.textContent).toContain("tako-notes");
    expect(button("Copy the prompt")).toBeTruthy();
    expect(button("Import all")).toBeUndefined();
  });

  it("takes the notes another AI wrote when they are pasted on the page, and says so there", async () => {
    await show({ local: false });
    const paste = new Event("paste", { bubbles: true, cancelable: true }) as ClipboardEvent;
    Object.defineProperty(paste, "clipboardData", { value: { getData: () => JSON.stringify({ format: "tako-notes", version: 2, from: "ChatGPT", about_me: { basics: ["I live in Pune."] } }) } });
    await act(async () => { host.dispatchEvent(paste); });
    expect(paste.defaultPrevented, "nothing behind gets it").toBe(true);
    await settle();
    expect(host.querySelector("[data-bring-notes]")).not.toBeNull();
    expect(host.querySelector("[data-bring-notes]")?.textContent).toMatch(/ChatGPT|notes/);
  });
});
