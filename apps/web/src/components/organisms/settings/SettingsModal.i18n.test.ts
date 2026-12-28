// @vitest-environment happy-dom
import { createElement } from "react";
import { afterEach, describe, expect, it } from "vite-plus/test";

import { setLocale } from "@/lib/i18n";
import { en, locales } from "@/locales";
import { StoreProvider } from "@/state/store";
import { drawnWindow } from "@/testing/drawn-window";

async function renderSettings(): Promise<string> {
  const { SettingsModal } = await import("./SettingsModal");
  return drawnWindow(createElement(StoreProvider, null, createElement(SettingsModal)));
}

afterEach(() => {
  setLocale("en");
});

describe("settings → general", () => {
  it("renders in the language the picker selected, and re-renders in the next one", async () => {
    setLocale("pt-br");
    const pt = await renderSettings();
    expect(pt).toContain("Configurações");
    expect(pt).toContain('aria-label="Idioma"');

    setLocale("ja");
    const ja = await renderSettings();
    expect(ja).toContain("設定");
    for (const key of ["settings.section.general", "settings.group.account", "settings.section.appearance", "settings.language.title", "notifications.title"] as const) {
      expect(locales.ja[key], key).toBeTruthy();
      expect(locales.ja[key], key).not.toBe(en[key]);
      expect(ja, key).toContain(locales.ja[key]!);
    }
    expect(ja).not.toContain('aria-label="Idioma"');
  });

  it("stays English when no language is picked", async () => {
    setLocale("en");
    const html = await renderSettings();
    expect(html).toContain('aria-label="Settings"');
    expect(html).toContain(">General</h2>");
    expect(html).toContain('aria-label="Language"');
  });
});
