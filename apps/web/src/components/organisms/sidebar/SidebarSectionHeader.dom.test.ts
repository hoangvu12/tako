// @vitest-environment happy-dom
import { act, createElement } from "react";
import { describe, expect, it, vi } from "vite-plus/test";

import { mounted } from "@/testing/mounted";
import { typeInto } from "@/testing/type-into";
import { SidebarSectionHeader, type SectionHeaderProps } from "./SidebarSectionHeader";

const heading = async (extra: Partial<SectionHeaderProps> = {}) => {
  const heard = { onToggle: vi.fn(), onMove: vi.fn(), onDragStart: vi.fn(), onDragEnd: vi.fn() };
  const page = await mounted(createElement(SidebarSectionHeader, { locale: "en", id: "user:Work", name: "Work", reorderable: true, hasMenu: true, ...heard, ...extra }));
  return { ...page, heard, line: page.find("[data-section]"), has: (selector: string) => page.find("[data-section]").querySelector(selector) !== null };
};

describe("a section's heading", () => {
  it("offers its menu by name, and only when it has one", async () => {
    expect((await heading()).has('[aria-label="Actions for Work"]')).toBe(true);
    expect((await heading({ hasMenu: false })).has('[aria-label="Actions for Work"]')).toBe(false);
  });

  it("says how many bots a folded section holds and what they want, and nothing while it is open", async () => {
    const inside = { count: 7, attention: { waiting: 1, unread: 2, working: 1 } };
    const open = await heading(inside);
    expect(open.line.textContent).toBe("Work");
    const folded = await heading({ ...inside, collapsed: true });
    expect(folded.find("[aria-expanded]").getAttribute("aria-expanded")).toBe("false");
    for (const words of ["7", "1 waiting for you", "2 unread", "1 working"]) expect(folded.line.textContent).toContain(words);
  });

  it("folds with a click and moves with Alt and an arrow", async () => {
    const { find, press, type, heard } = await heading();
    const name = find("button[aria-expanded]");
    await press(name);
    expect(heard.onToggle.mock.calls).toEqual([["user:Work"]]);
    await type(name, "ArrowUp", { altKey: true });
    await type(name, "ArrowDown", { altKey: true });
    await type(name, "ArrowDown");
    expect(heard.onMove.mock.calls).toEqual([["user:Work", -1], ["user:Work", 1]]);
  });

  it("is dragged by the whole line, and only when it can be moved", async () => {
    const drag = (line: HTMLElement) => act(async () => { line.dispatchEvent(new Event("dragstart", { bubbles: true })); });
    const movable = await heading();
    expect(movable.line.getAttribute("draggable")).toBe("true");
    await drag(movable.line);
    expect(movable.heard.onDragStart.mock.calls.map(([id]) => id)).toEqual(["user:Work"]);
    const fixed = await heading({ reorderable: false });
    expect(fixed.line.getAttribute("draggable")).toBe(null);
    await drag(fixed.line);
    expect(fixed.heard.onDragStart).not.toHaveBeenCalled();
  });
});

describe("a section's name field in its heading", () => {
  const nameField = async () => {
    const naming = { value: "New department", label: "New department name", onCommit: vi.fn(), onCancel: vi.fn() };
    const page = await heading({ naming });
    return { ...page, naming, field: page.find<HTMLInputElement>("input"), leave: (field: HTMLInputElement) => act(async () => field.blur()) };
  };

  it("takes focus with the name selected, in place of the name, its menu and its drag", async () => {
    const { field, has, line } = await nameField();
    expect(document.activeElement).toBe(field);
    expect([field.selectionStart, field.selectionEnd]).toEqual([0, "New department".length]);
    expect([field.getAttribute("aria-label"), field.maxLength]).toEqual(["New department name", 60]);
    expect([has("button"), line.getAttribute("draggable")]).toEqual([false, null]);
  });

  it("keeps what was typed on Enter, once, even when focus leaves after", async () => {
    const { naming, field, type, leave } = await nameField();
    typeInto(field, "Clients");
    await type(field, "Enter");
    await leave(field);
    expect(naming.onCommit.mock.calls).toEqual([["Clients"]]);
    expect(naming.onCancel).not.toHaveBeenCalled();
  });

  it("keeps it when focus leaves", async () => {
    const { naming, field, leave } = await nameField();
    typeInto(field, "Home");
    await leave(field);
    expect(naming.onCommit.mock.calls).toEqual([["Home"]]);
  });

  it("keeps nothing on Escape", async () => {
    const { naming, field, type, leave } = await nameField();
    await type(field, "Escape");
    await leave(field);
    expect(naming.onCancel).toHaveBeenCalledOnce();
    expect(naming.onCommit).not.toHaveBeenCalled();
  });
});
