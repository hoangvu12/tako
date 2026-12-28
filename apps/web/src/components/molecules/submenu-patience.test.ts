import { describe, expect, it } from "vite-plus/test";
import { towardSubmenu } from "./submenu-patience";

const submenu = { left: 300, right: 500, top: 100, bottom: 300 };

describe("towardSubmenu", () => {
  it("is true on the way from the pointer to the submenu's near edge, on either side", () => {
    expect(towardSubmenu({ x: 200, y: 150 }, { x: 260, y: 170 }, submenu)).toBe(true);
    expect(towardSubmenu({ x: 200, y: 150 }, { x: 200, y: 200 }, submenu)).toBe(false);
    expect(towardSubmenu({ x: 200, y: 150 }, { x: 150, y: 150 }, submenu)).toBe(false);
    const left = { left: 0, right: 100, top: 100, bottom: 300 };
    expect(towardSubmenu({ x: 200, y: 150 }, { x: 150, y: 160 }, left)).toBe(true);
    expect(towardSubmenu({ x: 200, y: 150 }, { x: 250, y: 160 }, left)).toBe(false);
  });

  it("forgives a steep start across the gap between rows, and a graze past the submenu's edge", () => {
    const tight = { left: 274, right: 454, top: 100, bottom: 222 };
    expect(towardSubmenu({ x: 158, y: 131 }, { x: 162, y: 136 }, tight)).toBe(true);
    expect(towardSubmenu({ x: 158, y: 102 }, { x: 164, y: 97 }, tight)).toBe(true);
    expect(towardSubmenu({ x: 158, y: 131 }, { x: 158, y: 145 }, tight)).toBe(false);
    expect(towardSubmenu({ x: 158, y: 131 }, { x: 160, y: 155 }, tight)).toBe(false);
    expect(towardSubmenu({ x: 158, y: 131 }, { x: 162, y: 136 }, { left: 0, right: 0, top: 0, bottom: 0 })).toBe(false);
  });
});
