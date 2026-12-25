import { describe, expect, it } from "vite-plus/test";

import { BOT_SETTINGS_SECTION_IDS } from "@/lib/last-bot-section";
import { PAGES, PANEL_TABS, SECTION_TARGET } from "./page-registry";

describe("the bot panel's page registry", () => {
  it("lands every settings section on a tab, and on a page that lives on that tab", () => {
    for (const id of BOT_SETTINGS_SECTION_IDS) {
      const target = SECTION_TARGET[id];
      expect(PANEL_TABS).toContain(target.tab);
      if (target.page) expect(PAGES[target.page].home, id).toBe(target.tab);
    }
  });
});
