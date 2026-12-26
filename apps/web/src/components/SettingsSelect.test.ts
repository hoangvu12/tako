// @vitest-environment happy-dom
import { act, createElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { SettingsSelect } from "./SettingsSelect";

let host: HTMLDivElement;
let root: Root;
const changes: string[] = [];
const outer = vi.fn();

function Harness({ folds = false }: { folds?: boolean }) {
  const [value, setValue] = useState("light");
  return createElement(SettingsSelect, {
    value,
    "aria-label": "Theme",
    options: [{ value: "system", label: "Follow System" }, { value: "light", label: "Light" }, { value: "dark", label: "Dark" },
      ...(folds ? [{ value: "sepia", label: "Sepia", underMore: true }, { value: "mint", label: "Mint", underMore: true }] : [])],
    onChange: (event) => { changes.push(event.target.value); setValue(event.target.value); },
  });
}

const trigger = () => host.querySelector<HTMLButtonElement>('[role="combobox"]')!;
const listbox = () => document.querySelector<HTMLElement>('[role="listbox"]:not([inert])');
const key = (target: Element, name: string) => act(async () => { target.dispatchEvent(new KeyboardEvent("keydown", { key: name, bubbles: true })); });

beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  changes.length = 0;
  outer.mockReset();
  window.addEventListener("keydown", outer);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => { root.render(createElement(Harness)); });
});
afterEach(async () => {
  window.removeEventListener("keydown", outer);
  await act(async () => { root.unmount(); });
  host.remove();
  vi.unstubAllGlobals();
});

describe("SettingsSelect", () => {
  it("shows its value as a pill and opens Grok's listbox on the chosen row, checked", async () => {
    expect(trigger().querySelector("span")!.textContent).toBe("Light");
    expect(trigger().getAttribute("aria-expanded")).toBe("false");
    await act(async () => { trigger().click(); });
    expect(trigger().getAttribute("aria-expanded")).toBe("true");
    const options = [...listbox()!.querySelectorAll('[role="option"]')];
    expect(options.map((option) => option.querySelector("span")!.textContent)).toEqual(["Follow System", "Light", "Dark"]);
    expect(options[1]!.getAttribute("aria-selected")).toBe("true");
    expect(options[1]!.hasAttribute("data-highlighted")).toBe(true);
    expect(options[1]!.querySelector('[data-icon-name="check"]')).not.toBeNull();
    expect(document.activeElement).toBe(listbox());
  });

  it("moves with the arrows, chooses with Enter and gives focus back to the pill", async () => {
    await key(trigger(), "ArrowDown");
    await key(listbox()!, "ArrowDown");
    await key(listbox()!, "Enter");
    expect(changes).toEqual(["dark"]);
    expect(listbox()).toBeNull();
    expect(trigger().querySelector("span")!.textContent).toBe("Dark");
    expect(document.activeElement).toBe(trigger());
  });

  it("closes on Escape without letting Settings close too", async () => {
    await act(async () => { trigger().click(); });
    await key(listbox()!, "Escape");
    expect(listbox()).toBeNull();
    expect(changes).toEqual([]);
    expect(outer).not.toHaveBeenCalledWith(expect.objectContaining({ key: "Escape" }));
  });

  it("keeps the folded options under More, which opens them in the same menu, and shows a folded one once it is chosen", async () => {
    await act(async () => { root.render(createElement(Harness, { folds: true })); });
    const names = () => [...listbox()!.querySelectorAll('[role="option"]')].map((option) => option.textContent);
    await act(async () => { trigger().click(); });
    expect(names()).toEqual(["Follow System", "Light", "Dark", "More"]);
    await key(listbox()!, "End");
    await key(listbox()!, "Enter");
    expect(changes).toEqual([]);
    expect(names()).toEqual(["Follow System", "Light", "Dark", "Sepia", "Mint"]);
    await key(listbox()!, "ArrowDown");
    await key(listbox()!, "Enter");
    expect(changes).toEqual(["mint"]);
    await act(async () => { trigger().click(); });
    expect(names()).toEqual(["Follow System", "Light", "Dark", "Mint", "More"]);
  });

  it("closes when a press lands outside it", async () => {
    await act(async () => { trigger().click(); });
    await act(async () => { document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true })); });
    expect(listbox()).toBeNull();
  });
});

describe("a list near the window's edge", () => {
  const LANGUAGES = Array.from({ length: 30 }, (_, at) => ({ value: `l${at}`, label: `Language ${at}` }));
  const openAt = async (top: number, windowHeight: number) => {
    vi.stubGlobal("innerHeight", windowHeight);
    await act(async () => { root.render(createElement(SettingsSelect, { value: "l0", "aria-label": "Language", options: LANGUAGES, onChange: () => {} })); });
    vi.spyOn(trigger(), "getBoundingClientRect").mockReturnValue(new DOMRect(600, top, 120, 28));
    await act(async () => { trigger().click(); });
    const { top: from, bottom, maxHeight } = listbox()!.style;
    const height = parseFloat(maxHeight);
    return from ? { top: parseFloat(from), bottom: parseFloat(from) + height } : { top: windowHeight - parseFloat(bottom) - height, bottom: windowHeight - parseFloat(bottom) };
  };

  it.each([
    ["low in a tall window", 822, 1000],
    ["high in a tall window", 40, 1000],
    ["in the middle of a short window", 190, 400],
    ["at the foot of a short window", 360, 400],
  ])("stays inside the window with a trigger %s", async (_where, top, windowHeight) => {
    const list = await openAt(top, windowHeight);
    expect(list.top).toBeGreaterThanOrEqual(8);
    expect(list.bottom).toBeLessThanOrEqual(windowHeight - 8);
    expect(list.bottom - list.top).toBeGreaterThan(100);
  });
});

describe("pressing the pill", () => {
  const press = () => act(async () => { trigger().dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerType: "mouse", button: 0 })); });

  it("opens on the press and stays open when the button is let go on it", async () => {
    await press();
    await act(async () => { trigger().dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 })); });
    expect(listbox()).not.toBeNull();
  });

  it("answers a screen reader's press and a tap after a press that was let go elsewhere", async () => {
    await press();
    await key(listbox()!, "Escape");
    await act(async () => { trigger().dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 0 })); });
    expect(listbox()).not.toBeNull();
    await key(listbox()!, "Escape");
    await press();
    await key(listbox()!, "Escape");
    await act(async () => { trigger().dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerType: "touch", button: 0 })); });
    await act(async () => { trigger().dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 })); });
    expect(listbox()).not.toBeNull();
  });
});
