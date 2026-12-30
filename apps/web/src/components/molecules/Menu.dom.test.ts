// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { closeTopLayer } from "@/mobile/back-layers";
import { createMenuController, Menu, MenuRows, MenuTrigger, SharedMenu, type MenuRow } from "./Menu";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const rename = vi.fn();
const move = vi.fn();
const rows: MenuRow[] = [
  { key: "rename", label: "Rename", onSelect: rename },
  { key: "off", label: "Not now", disabled: true, onSelect: rename },
  { key: "move", label: "Move to", submenu: [{ key: "work", label: "Work", onSelect: () => move("work") }, { key: "home", label: "Home", onSelect: () => move("home") }] },
];
let root: Root;
const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });
const menus = () => [...document.querySelectorAll("[role=menu]:not([data-ending-style])")].map((menu) => menu.getAttribute("aria-label"));
const focused = () => document.activeElement?.getAttribute("data-menu-key") ?? document.activeElement?.textContent;
const press = async (key: string) => {
  await act(async () => { document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })); });
  await settle();
};

beforeEach(async () => {
  rename.mockClear();
  move.mockClear();
  root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () => root.render(createElement(Menu, { label: "Actions", rows, children: createElement(MenuTrigger, null, "Open") })));
  await act(async () => document.querySelector("button")!.focus());
  await press("ArrowDown");
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
});

it("opens from the keyboard on its first row and runs the row Enter is pressed on", async () => {
  expect(menus()).toEqual(["Actions"]);
  expect(focused()).toBe("rename");
  await press("Enter");
  expect(rename).toHaveBeenCalledOnce();
  await vi.waitFor(() => expect(menus()).toEqual([]));
  expect(focused()).toBe("Open");
});

it("opens a submenu with the arrow, and Escape closes only that one", async () => {
  await press("End");
  await press("ArrowRight");
  expect(menus()).toEqual(["Actions", "Move to"]);
  expect(focused()).toBe("work");
  await press("Escape");
  await vi.waitFor(() => expect(menus()).toEqual(["Actions"]));
  expect(focused()).toBe("move");
});

it("closes everything once a submenu row runs", async () => {
  await press("End");
  await press("ArrowRight");
  await press("ArrowDown");
  await press("Enter");
  expect(move).toHaveBeenCalledExactlyOnceWith("home");
  await vi.waitFor(() => expect(menus()).toEqual([]));
});

describe("on the phone", () => {
  const shared = createMenuController<string>();
  const labels = () => [...document.querySelectorAll("[role=menu]:not([data-ending-style]) [role=menuitem]")].map((row) => row.getAttribute("aria-label") ?? row.textContent);
  const choose = async (key: string) => {
    await act(async () => { document.querySelector<HTMLElement>(`[data-menu-key=${key}]`)!.click(); });
    await settle();
  };
  const goBack = async () => {
    let wasTaken = false;
    await act(async () => { wasTaken = closeTopLayer(); });
    await settle();
    return wasTaken;
  };
  const first = ["Rename", "Not now", "Move to"];
  const second = ["Move to, back to the menu", "Work", "Home"];

  beforeEach(async () => {
    document.documentElement.dataset.mobileApp = "true";
    await act(async () => root.unmount());
    root = createRoot(document.body.appendChild(document.createElement("div")));
  });
  afterEach(() => { delete document.documentElement.dataset.mobileApp; });

  const kinds = {
    "a button's menu": () => createElement(Menu, { label: "Actions", rows, children: createElement(MenuTrigger, null, "Open") }),
    "a held row's menu": () => createElement(SharedMenu<string>, { controller: shared, label: () => "Actions", triggerArea: createElement(MenuTrigger, { controller: shared, payload: "one" }, "Open"), children: () => createElement(MenuRows, { rows }) }),
  };

  it.each(Object.entries(kinds))("%s shows its second list in its own place, and Back and Escape return to the first before they close it", async (_, menu) => {
    await act(async () => root.render(menu()));
    await act(async () => document.querySelector("button")!.focus());
    await press("ArrowDown");
    expect(labels()).toEqual(first);

    await choose("move");
    expect(menus()).toEqual(["Actions"]);
    expect(labels()).toEqual(second);
    await choose("back");
    expect(labels()).toEqual(first);

    await choose("move");
    await press("Escape");
    expect(labels()).toEqual(first);

    await choose("move");
    expect(await goBack()).toBe(true);
    expect(labels()).toEqual(first);
    expect(await goBack()).toBe(true);
    await vi.waitFor(() => expect(menus()).toEqual([]));
    expect(await goBack()).toBe(false);
  });

  it("runs a row of the second list, closes, and starts at the first list when opened again", async () => {
    await act(async () => root.render(kinds["a button's menu"]()));
    await act(async () => document.querySelector("button")!.focus());
    await press("ArrowDown");
    await choose("move");
    await choose("home");
    expect(move).toHaveBeenCalledExactlyOnceWith("home");
    await vi.waitFor(() => expect(menus()).toEqual([]));
    await act(async () => document.querySelector("button")!.focus());
    await press("ArrowDown");
    expect(labels()).toEqual(first);
  });
});
