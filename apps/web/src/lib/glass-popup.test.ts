import { expect, it } from "vite-plus/test";
import { glassPopupTopInset } from "./glass-popup";

it("stays clear of the window's own buttons", () => {
  expect(glassPopupTopInset("mac-inset")).toBe(56);
  expect(glassPopupTopInset("win-caption")).toBe(56);
  expect(glassPopupTopInset("native")).toBe(24);
});
