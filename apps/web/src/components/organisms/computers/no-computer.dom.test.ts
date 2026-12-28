// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { BotEditorStore, initialState, type Action } from "@/state/store";
import { engine, makeBot } from "@/testing/computer-panel";
import { ComputerTab } from "./ComputerTab";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
let actions: Action[];

beforeEach(() => {
  actions = [];
  vi.stubGlobal("fetch", async (path: string) => Response.json(path.startsWith("/api/bots/scout/computer?") ? { surface: "off" } : {}));
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

describe("the Computer tab of a bot with no computer here", () => {
  it("says so and leads to the page where a computer is connected, instead of a picture of no screen", async () => {
    const value = {
      state: { ...initialState, hydrated: true as const, instances: [engine] }, dispatch: (action: Action) => { actions.push(action); },
      flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {},
    };
    await act(async () => root.render(createElement(BotEditorStore, { value, children: createElement(ComputerTab, { bot: makeBot() }) })));
    const choose = () => [...host.querySelectorAll("button")].find((one) => one.textContent === "Choose a computer");
    await vi.waitFor(async () => { await act(async () => {}); expect(choose()).toBeDefined(); });
    expect(host.textContent).toContain("Scout has no computer to use here yet.");
    expect(host.textContent).not.toContain("No screen");

    await act(async () => { choose()!.click(); });
    expect(actions).toContainEqual({ type: "toggleAppSettings", open: true, section: "computer" });
  });
});
