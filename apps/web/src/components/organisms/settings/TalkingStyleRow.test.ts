// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { setLocale } from "@/lib/i18n";

const f = vi.hoisted(() => ({ config: {} as object, api: vi.fn(), dispatch: vi.fn() }));
vi.mock("@/state/store", () => ({ api: f.api, useStore: () => ({ state: { config: f.config }, dispatch: f.dispatch }) }));
const { TalkingStyleRow } = await import("./AppSettingsRows");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLDivElement, root: Root;
const radios = () => [...host.querySelectorAll<HTMLElement>('[role="radio"]')];
const chosen = () => host.querySelector('[role="radio"][aria-checked="true"]')?.textContent;
const pick = async (name: string) => { await act(async () => { radios().find((radio) => radio.textContent === name)!.click(); }); };
const show = async () => { await act(async () => { root.render(createElement(TalkingStyleRow)); }); };

beforeEach(() => {
  setLocale("en");
  f.config = {};
  f.api.mockReset();
  f.dispatch.mockReset();
  f.api.mockImplementation(async (_path: string, init?: { body?: string }) => JSON.parse(init?.body ?? "{}"));
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

describe("the Talking style row", () => {
  it("offers the three styles and reads Warm before any is chosen", async () => {
    await show();
    expect(host.textContent).toContain("Talking style");
    expect(host.querySelector('[role="radiogroup"]')?.getAttribute("aria-label")).toBe("Talking style");
    expect(radios().map((radio) => radio.textContent)).toEqual(["Casual", "Warm", "Plain"]);
    expect(chosen()).toBe("Warm");
  });

  it("shows the saved style and saves a new one to the app config", async () => {
    f.config = { talkingStyle: "native" };
    await show();
    expect(chosen()).toBe("Plain");
    await pick("Casual");
    expect(f.api).toHaveBeenCalledWith("/api/config", { method: "PATCH", body: JSON.stringify({ talkingStyle: "casual" }) });
    expect(f.dispatch).toHaveBeenCalledWith({ type: "configStatus", config: { talkingStyle: "casual" } });
  });

  it("says so when the save fails", async () => {
    f.api.mockRejectedValue(new Error("offline"));
    await show();
    await pick("Casual");
    expect(host.querySelector('[role="alert"]')?.textContent).toBe("offline");
  });

  it("keeps the picked style in Spanish when a live config update lands after the save", async () => {
    setLocale("es");
    const { configStatusFromFrame } = await import("@/state/config-status");
    f.dispatch.mockImplementation((action: { config: object }) => { f.config = action.config; });
    await show();
    expect(radios().map((radio) => radio.textContent)).toEqual(["Informal", "Cercano", "Sencillo"]);
    await pick("Sencillo");
    await show();
    expect(chosen()).toBe("Sencillo");
    f.config = configStatusFromFrame({ language: "es", talkingStyle: "native" } as Parameters<typeof configStatusFromFrame>[0]);
    await show();
    expect(chosen()).toBe("Sencillo");
  });
});
