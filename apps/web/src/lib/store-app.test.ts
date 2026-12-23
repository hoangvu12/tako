// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vite-plus/test";
import { panelTabs, screenViewAllowed } from "./store-app";

afterEach(() => { delete document.documentElement.dataset.mobileApp; });

describe("store app", () => {

  it("shows a bot's Designs on a computer only", () => {
    expect(panelTabs()).toContain("designs");
    for (const kind of ["web", "android", "ios"]) {
      document.documentElement.dataset.mobileApp = kind;
      expect(panelTabs()).not.toContain("designs");
    }
  });

  it("keeps the computer tab on the phone, the iPhone included, and leaves it out of the desktop panel", () => {
    expect(panelTabs()).not.toContain("computer");
    for (const kind of ["web", "android", "ios"]) {
      document.documentElement.dataset.mobileApp = kind;
      expect(screenViewAllowed()).toBe(true);
      expect(panelTabs()).toContain("computer");
    }
  });
});
