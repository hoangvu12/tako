import { describe, expect, it } from "vite-plus/test";

import en from "@/locales/en.json";
import { BOT_SETTINGS_SECTION_IDS } from "@/lib/last-bot-section";
import { PAGES, pageTarget, PANEL_TABS, sectionTarget, TAB_LABEL, type PanelPage } from "./page-registry";

describe("the bot panel's page registry", () => {
  it("lands every settings section on a tab, and a page on the tab it lives on", () => {
    for (const id of BOT_SETTINGS_SECTION_IDS) {
      const target = sectionTarget(id);
      expect(PANEL_TABS).toContain(target.tab);
      if (target.page) expect(PAGES[target.page].home, id).toBe(target.tab);
    }
  });

  it.each([
    ["overview", { tab: "details" }], ["identity", { tab: "advanced", sheet: "identity" }],
    ["soul", { tab: "advanced", sheet: "instructions" }],
    ["skills", { tab: "advanced", sheet: "skills" }], ["memory", { tab: "advanced", sheet: "memory" }], ["routines", { tab: "details", page: "routines" }],
    ["access", { tab: "advanced", anchor: "access" }], ["model", { tab: "details", anchor: "model" }], ["permissions", { tab: "advanced", sheet: "permissions" }],
    ["voice", { tab: "advanced", anchor: "call" }], ["history", { tab: "details" }], ["usage", { tab: "details", anchor: "model" }],
    ["library", { tab: "advanced", anchor: "library" }],
  ] as const)("sends a %s link to %o", (section, target) => {
    expect(sectionTarget(section)).toEqual(target);
  });

  it("names every page and every tab in English copy", () => {
    const keys = en as Record<string, string>;
    for (const id of Object.keys(PAGES) as PanelPage[]) expect(keys[PAGES[id].title], id).toBeTruthy();
    expect(PANEL_TABS.map((tab) => keys[TAB_LABEL[tab]])).toEqual(["Details", "Computer", "Designs", "Advanced"]);
  });

  it("lands a link to Bot settings on the Advanced tab, to a page of the panel on that page, and to a window over the Advanced tab", () => {
    expect(pageTarget("settings")).toEqual({ tab: "advanced" });
    expect(pageTarget("routines")).toEqual({ tab: "details", page: "routines" });
    expect(pageTarget("library")).toEqual({ tab: "advanced", page: "library" });
    for (const page of ["instructions", "memory", "folder", "backups", "tools"] as const) expect(pageTarget(page), page).toEqual({ tab: "advanced", sheet: page });
    expect(pageTarget("mcp")).toEqual({ tab: "advanced", sheet: "tools" });
  });
});
