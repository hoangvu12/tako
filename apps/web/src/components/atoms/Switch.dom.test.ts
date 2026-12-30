// @vitest-environment happy-dom
import { act, createElement } from "react";
import { expect, it, vi } from "vite-plus/test";
import { mounted } from "@/testing/mounted";
import { Switch } from "./Switch";

const isOn = (button: HTMLElement) => button.getAttribute("aria-checked") === "true";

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
