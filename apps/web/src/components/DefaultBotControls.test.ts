import { describe, expect, it } from "vite-plus/test";

import en from "../locales/en.json";

describe("hiding dusk bot from the sidebar", () => {
  for (const key of ["defaultBot.hidden", "defaultBot.hideHint"] as const) {
    it(`${key} names the page of the bot's settings that shows it again`, () => {
      expect(en[key]).toContain(en["botPanel.ui.botSettingsSectionsIdentity"]);
    });
  }
});
