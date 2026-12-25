// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { initialState, type AppState, type Bot } from "@/state/store";
import type { MobileConnectionRecord } from "../../../../packages/shared/mobile-link";
import type { MobilePlatform } from "./platform";
import { useShortcuts, type ShortcutsBridge } from "./shortcuts";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const record = (id: string, environmentId: string, label: string) => ({ id, environmentId, label } as MobileConnectionRecord);
const linked = [record("home", "env-home", "Home Mac"), record("cloud", "env-cloud", "my cloud")];
const kiln = { id: "kiln", name: "Kiln", threadId: "t-kiln", messages: [] } as unknown as Bot;

let root: Root, host: HTMLDivElement, setBots: ReturnType<typeof vi.fn<ShortcutsBridge["setBots"]>>, forget: ReturnType<typeof vi.fn<ShortcutsBridge["forget"]>>, bridge: ShortcutsBridge;
beforeEach(() => {
  host = document.createElement("div"); root = createRoot(host);
  setBots = vi.fn<ShortcutsBridge["setBots"]>(); forget = vi.fn<ShortcutsBridge["forget"]>();
  bridge = { setBots, forget };
});
afterEach(() => { act(() => root.unmount()); });

function mount(state: Partial<AppState>, connections = linked) {
  const dispatch = vi.fn(), switchTo = vi.fn(async () => {}), openChat = vi.fn();
  const full = { ...initialState, hydrated: true, connected: true, bots: [kiln], ...state } as AppState;
  const Probe = () => { useShortcuts({ platform: { shortcuts: bridge } as unknown as MobilePlatform, state: full, dispatch, place: "home", connections, loaded: true, switchTo, openChat }); return null; };
  act(() => root.render(createElement(Probe)));
}

describe("app shortcuts", () => {
  it("lists the place's bots by name and forgets them once no place is left", () => {
    mount({});
    expect(setBots).toHaveBeenCalledWith({ place: "env-home", placeName: "Home Mac", bots: [{ id: "kiln", name: "Kiln" }], places: ["env-home", "env-cloud"] });
    act(() => root.unmount()); root = createRoot(host);
    mount({}, []);
    expect(forget).toHaveBeenCalledOnce();
  });
});
