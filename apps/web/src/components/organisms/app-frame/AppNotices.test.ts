// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { setLocale } from "@/lib/i18n";
import { EMPTY_ONBOARDING, LOCAL_VIEWER, MET_CHIEF_HINT } from "@/lib/onboarding";
import { forgetAnswers } from "@/state/server-data/kept-answers";
import { BotEditorStore, initialState, type AppState } from "@/state/store";
import { AppNotices } from "./AppNotices";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const SLEEPS = "Your routines won't run while this Mac sleeps";
const keepAwakePluggedIn = vi.fn(async () => {});
const chat = (turns: number) => [{ id: "bot", tasks: [{ threadId: "t", createdAt: 1, usage: { turns } }] }];
let host: HTMLDivElement, root: Root;

beforeEach(() => {
  setLocale("en");
  forgetAnswers();
  localStorage.clear();
  sessionStorage.clear();
  keepAwakePluggedIn.mockClear();
  vi.stubGlobal("fetch", async () => Response.json({}));
  window.takoDesktop = { platform: "darwin", app: { ownPage: true }, routines: { wakeState: async () => ({ pluggedIn: false, sleptAt: Date.now() }), keepAwakePluggedIn } } as unknown as typeof window.takoDesktop;
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  delete window.takoDesktop;
  vi.unstubAllGlobals();
});

async function open({ bots, routine = { id: "r", enabled: true, runOn: "here" }, hintsSeen = [] }: { bots: object[]; routine?: object; hintsSeen?: string[] }) {
  const state = {
    ...initialState, connected: true, hydrated: true, bots, routines: [routine],
    instances: [{ instanceId: "claude", snapshot: { state: "available", authenticated: true } }],
    config: { onboarding: { ...EMPTY_ONBOARDING, completedAt: "2026-09-01", version: 1, hintsSeen } },
  } as unknown as AppState;
  const value = { state, dispatch: vi.fn(), flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} };
  await act(async () => root.render(createElement(BotEditorStore, { value, children: createElement(AppNotices, { viewer: LOCAL_VIEWER }) })));
  await act(async () => { await new Promise((done) => setTimeout(done, 20)); });
}

describe("a routine on this computer while it sleeps", () => {
  it("gets keeping it awake while plugged in", async () => {
    await open({ bots: chat(50) });
    expect(host.textContent).toContain(SLEEPS);
    await act(async () => [...host.querySelectorAll("button")].find((button) => button.textContent === "Keep Mac awake while plugged in")!.click());
    expect(keepAwakePluggedIn).toHaveBeenCalledWith(true);
    expect(host.textContent).toBe("");
  });

  it("stays, saying so, when the choice could not be saved", async () => {
    keepAwakePluggedIn.mockRejectedValueOnce(new Error("EACCES: permission denied"));
    await open({ bots: chat(50) });
    const press = () => act(async () => [...host.querySelectorAll("button")].find((button) => button.textContent === "Keep Mac awake while plugged in")!.click());
    await press();
    expect(host.textContent).toContain(SLEEPS);
    expect(host.querySelector("[role=alert]")?.textContent).toBe("Couldn't save this setting. Try again.");
    await press();
    expect(host.textContent).toBe("");
  });

  it("stays quiet about routines another device runs", async () => {
    await open({ bots: [...chat(50), { id: "away", device: { id: "laptop-c", name: "laptop-c" }, deviceOffline: false }], routine: { id: "r", botId: "away", enabled: true, runOn: "here" } });
    expect(host.textContent).not.toContain("while this Mac sleeps");
  });

  it("waits for the first conversation after meeting the Chief to have a reply", async () => {
    await open({ bots: chat(0), hintsSeen: [MET_CHIEF_HINT] });
    expect(host.textContent).toBe("");
    await open({ bots: chat(1), hintsSeen: [MET_CHIEF_HINT] });
    expect(host.textContent).toContain(SLEEPS);
  });
});
