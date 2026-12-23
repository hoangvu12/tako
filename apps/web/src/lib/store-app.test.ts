// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vite-plus/test";
import { panelTabs, screenViewAllowed } from "./store-app";

afterEach(() => { delete document.documentElement.dataset.mobileApp; });

describe("store app", () => {

  it("shows a bot's Designs on a computer only, and never a room's", () => {
    expect(panelTabs()).toContain("designs");
    expect(panelTabs("room")).not.toContain("designs");
    for (const kind of ["web", "android", "ios"]) {
      document.documentElement.dataset.mobileApp = kind;
      expect(panelTabs()).not.toContain("designs");
    }
  });

  it("keeps the computer tab on the phone, the iPhone included, and leaves it out of the desktop panel", () => {
    for (const of of ["bot", "room"] as const) expect(panelTabs(of)).not.toContain("computer");
    for (const kind of ["web", "android", "ios"]) {
      document.documentElement.dataset.mobileApp = kind;
      expect(screenViewAllowed()).toBe(true);
      expect(panelTabs()).toContain("computer");
      expect(panelTabs("room")).toContain("computer");
    }
  });
});
