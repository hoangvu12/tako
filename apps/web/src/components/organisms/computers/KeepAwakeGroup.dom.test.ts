// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vite-plus/test";

import { setLocale } from "@/lib/i18n";
import { KeepAwakeGroup } from "./KeepAwakeGroup";

const OFF: DesktopRoutineWake = { keepAwake: false, hold: false, pluggedIn: false, reason: "off", at: null, onBattery: false };
afterEach(() => { vi.unstubAllGlobals(); delete (window as { takoDesktop?: unknown }).takoDesktop; document.body.replaceChildren(); });

it("says a keep awake switch wasn't saved, until it is", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  setLocale("en");
  const keepAwakePluggedIn = vi.fn().mockRejectedValueOnce(new Error("disk full")).mockResolvedValueOnce({ ...OFF, pluggedIn: true });
  (window as { takoDesktop?: unknown }).takoDesktop = { platform: "darwin", routines: { wakeState: async () => OFF, keepAwakePluggedIn } };
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  await act(async () => root.render(createElement(KeepAwakeGroup, { phones: false })));
  const pluggedIn = () => [...host.querySelectorAll<HTMLElement>('[role="switch"]')].at(-1)!;
  await act(async () => pluggedIn().click());
  expect(host.textContent).toContain("Couldn't save this setting. Try again.");
  expect(pluggedIn().getAttribute("aria-checked")).toBe("false");
  await act(async () => pluggedIn().click());
  expect(host.textContent).not.toContain("Couldn't save this setting.");
  expect(pluggedIn().getAttribute("aria-checked")).toBe("true");
  await act(async () => root.unmount());
});

it("keeps the computer awake for a phone only while the phone connection is on", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  setLocale("en");
  let saved = { enabled: false, keepAwake: false, port: 0, devices: [], pairing: null };
  const keepAwake = async (on: boolean) => (saved = { ...saved, keepAwake: on });
  const show = async () => {
    (window as { takoDesktop?: unknown }).takoDesktop = { companion: { state: async () => saved, keepAwake } };
    const host = document.body.appendChild(document.createElement("div"));
    const root = createRoot(host);
    await act(async () => root.render(createElement(KeepAwakeGroup, { phones: true })));
    return { toggle: host.querySelector<HTMLButtonElement>('[role="switch"][aria-label="Keep this computer awake for your phone"]')!, close: () => act(async () => root.unmount()) };
  };
  const off = await show();
  expect(off.toggle.disabled).toBe(true);
  await off.close();
  saved = { ...saved, enabled: true };
  const on = await show();
  await act(async () => on.toggle.click());
  expect(on.toggle.getAttribute("aria-checked")).toBe("true");
  expect(saved.keepAwake).toBe(true);
  await on.close();
});
