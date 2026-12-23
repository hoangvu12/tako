// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { t } from "@/lib/i18n";
import { PlatformContext, webPlatform } from "../platform";
import { closeTopSheet } from "../Sheet";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@/state/store", async (original) => ({
  ...await original<typeof import("@/state/store")>(),
  useStore: () => ({
    state: { connected: true, notifications: [], bots: [], config: { profile: { name: "Karol" } } },
    dispatch: vi.fn(),
  }),
}));

vi.mock("../consent/AiConsent", () => ({
  useAiConsent: () => null,
}));

import { SettingsSheet } from "./SettingsSheet";

let host: HTMLDivElement;
let root: Root;
let fetchSpy: ReturnType<typeof vi.spyOn>;

const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });
const pageTitled = (title: string) => document.querySelector(`section[aria-label="${title}"]`);

beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("{}", { status: 200 }));
});

afterEach(() => {
  fetchSpy.mockRestore();
  act(() => root.unmount());
  host.remove();
});

const openSettings = async () => {
  const onClose = vi.fn();
  await act(async () => {
    root.render(createElement(PlatformContext, { value: { ...webPlatform(), native: false, kind: "web" } },
      createElement("div", { className: "dusk-mobile" },
        createElement(SettingsSheet, { sheet: { kind: "settings" }, open: true, onClose, onOpenSheet: vi.fn(), onOpenChat: vi.fn() }))));
  });
  await settle();
  return onClose;
};
const press = async (label: string) => {
  const button = [...document.querySelectorAll("button")].findLast((candidate) => candidate.textContent?.includes(label));
  await act(async () => { button!.click(); });
  await settle();
};

describe("Android's back in Settings", () => {
  it("steps back from a page to the list, and only then closes Settings", async () => {
    const onClose = await openSettings();
    await press(t("mobile.settings.language"));
    expect(pageTitled(t("mobile.settings.language"))).not.toBeNull();

    await act(async () => { expect(closeTopSheet()).toBe(true); });
    await settle();
    expect(onClose).not.toHaveBeenCalled();

    await act(async () => { expect(closeTopSheet()).toBe(true); });
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("asks before it drops what was typed in About you", async () => {
    const onClose = await openSettings();
    await press("Karol");
    const name = pageTitled("About you")!.querySelector<HTMLInputElement>('input[autocomplete="name"]')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(name, "Karol W");
      name.dispatchEvent(new Event("input", { bubbles: true }));
    });

    await act(async () => { closeTopSheet(); });
    await press("Keep editing");
    expect(name.value).toBe("Karol W");
    expect(pageTitled("About you")).not.toBeNull();

    await act(async () => { closeTopSheet(); });
    await press("Discard");
    await act(async () => { await vi.waitFor(() => expect(pageTitled("About you")).toBeNull()); });
    expect(onClose).not.toHaveBeenCalled();
  });
});
