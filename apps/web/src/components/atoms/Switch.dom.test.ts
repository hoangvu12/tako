// @vitest-environment happy-dom
import { act, createElement } from "react";
import { afterEach, expect, it, vi } from "vite-plus/test";
import { installSystemControls, type ControlCover, type SystemControl } from "@/lib/system-control";
import { mounted } from "@/testing/mounted";
import { Switch } from "./Switch";

const ALWAYS_IN_VIEW: ControlCover = { coveringLeft: () => null, ownHit: () => true, areaUncovered: () => true, sliding: () => false };
const isOn = (button: HTMLElement) => button.getAttribute("aria-checked") === "true";

afterEach(() => installSystemControls(null, ALWAYS_IN_VIEW));

it("shows the new state at once, takes no other press while it saves, and goes back when the save failed", async () => {
  const save = Promise.withResolvers<void>();
  const change = vi.fn(() => save.promise);
  const page = await mounted(createElement(Switch, { checked: false, onCheckedChange: change, "aria-label": "Notifications" }));
  const button = page.find("button");
  await page.press(button);
  expect(isOn(button)).toBe(true);
  expect(button.getAttribute("aria-busy")).toBe("true");
  await page.press(button);
  expect(change.mock.calls).toEqual([[true]]);

  await act(async () => save.resolve());
  expect(isOn(button)).toBe(false);
  expect(button.getAttribute("aria-busy")).toBeNull();
});

it("keeps the new state when the save worked", async () => {
  const save = Promise.withResolvers<void>();
  const shown = (checked: boolean) => createElement(Switch, { checked, onCheckedChange: () => save.promise, "aria-label": "Notifications" });
  const page = await mounted(shown(false));
  await page.press(page.find("button"));
  await page.show(shown(true));
  await act(async () => save.resolve());
  expect(isOn(page.find("button"))).toBe(true);
});

it("stays as pressed while its owner is busy saving, then shows what the owner has", async () => {
  const change = vi.fn();
  const shown = (busy: boolean) => createElement(Switch, { checked: false, busy, disabled: busy, onCheckedChange: change, "aria-label": "Notifications" });
  const page = await mounted(shown(false));
  change.mockImplementation(() => void page.show(shown(true)));
  const button = page.find<HTMLButtonElement>("button");
  await page.press(button);
  expect({ on: isOn(button), off: button.disabled, busy: button.getAttribute("aria-busy") }).toEqual({ on: true, off: false, busy: "true" });
  await page.press(button);
  expect(change).toHaveBeenCalledTimes(1);
  await page.show(shown(false));
  expect(isOn(button)).toBe(false);
});

it("is only off, never saving, when its owner can't use it right now", async () => {
  const shown = (disabled: boolean) => createElement(Switch, { checked: false, disabled, onCheckedChange: () => void page.show(shown(true)), "aria-label": "Notifications" });
  const page = await mounted(shown(false));
  const button = page.find<HTMLButtonElement>("button");
  await page.press(button);
  expect({ on: isOn(button), off: button.disabled, busy: button.getAttribute("aria-busy") }).toEqual({ on: false, off: true, busy: null });
});

it("goes back at once when its owner took no notice of the press", async () => {
  const page = await mounted(createElement(Switch, { checked: false, onCheckedChange: () => undefined, "aria-label": "Notifications" }));
  await page.press(page.find("button"));
  expect(isOn(page.find("button"))).toBe(false);
});

it("turns with Enter, and sends no form around it", async () => {
  const change = vi.fn();
  const submit = vi.fn((event: Event) => event.preventDefault());
  const page = await mounted(createElement("form", { onSubmit: submit as never }, createElement(Switch, { checked: false, onCheckedChange: change, "aria-label": "Notifications" })));
  await page.type(page.find("button"), "Enter");
  expect(change).toHaveBeenCalledWith(true);
  expect(submit).not.toHaveBeenCalled();
});

it("leaves the drawing to the phone's own switch and hears its changes", async () => {
  const placed: SystemControl[] = [];
  const listeners = new Map<string, (value: boolean) => void>();
  installSystemControls({
    place: async (id, control) => { placed.push(control); listeners.set(id, (value) => tell(id, value)); return true; },
    remove: () => undefined,
    onChange: (listener) => { tell = listener; return () => undefined; },
  }, ALWAYS_IN_VIEW);
  let tell: (id: string, value: boolean) => void = () => undefined;
  const change = vi.fn();
  const page = await mounted(createElement(Switch, { checked: false, onCheckedChange: change, "aria-label": "Notifications" }));
  expect(placed.at(-1)).toMatchObject({ kind: "switch", on: false, label: "Notifications" });
  expect(page.find("button").style.visibility).toBe("hidden");
  await act(async () => { for (const flip of listeners.values()) flip(true); });
  expect(change.mock.calls).toEqual([[true]]);
});
