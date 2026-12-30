import { describe, expect, it } from "vite-plus/test";

import { BOT_SETTINGS_SECTION_IDS } from "@/lib/last-bot-section";
import { pageTarget, PANEL_TABS, sectionTarget } from "./page-registry";

describe("the bot panel's page registry", () => {
  it("lands every settings section on a tab", () => {
    for (const id of BOT_SETTINGS_SECTION_IDS) {
      expect(PANEL_TABS, id).toContain(sectionTarget(id).tab);
    }
  });

  it.each([
    ["overview", { tab: "details" }], ["identity", { tab: "advanced", sheet: "identity" }],
    ["soul", { tab: "advanced", sheet: "instructions" }],
    ["skills", { tab: "advanced", sheet: "skills" }], ["memory", { tab: "advanced", sheet: "memory" }], ["routines", { tab: "details", anchor: "routines" }],
    ["access", { tab: "advanced", anchor: "access" }], ["model", { tab: "details", anchor: "model" }], ["permissions", { tab: "advanced", sheet: "permissions" }],
    ["voice", { tab: "advanced", anchor: "call" }], ["history", { tab: "details" }], ["usage", { tab: "details", anchor: "model" }],
    ["library", { tab: "library" }],
  ] as const)("sends a %s link to %o", (section, target) => {
    expect(sectionTarget(section)).toEqual(target);
  });

  it("lands a link to Bot settings on the Advanced tab, to the routines on the Details tab at them, and to a window over the Advanced tab", () => {
    expect(pageTarget("settings")).toEqual({ tab: "advanced" });
    expect(pageTarget("routines")).toEqual({ tab: "details", anchor: "routines" });
    expect(pageTarget("library")).toEqual({ tab: "library" });
    for (const page of ["instructions", "memory", "folder", "backups", "tools"] as const) expect(pageTarget(page), page).toEqual({ tab: "advanced", sheet: page });
    expect(pageTarget("mcp")).toEqual({ tab: "advanced", sheet: "tools" });
  });
});
