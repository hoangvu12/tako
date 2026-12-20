import { describe, expect, it, afterEach } from "vite-plus/test";

import { setLocale, t } from "@/lib/i18n";
import { locales } from "@/locales";
import { approvalModeOptions } from "./ApprovalModeSelector";

const PACKS = Object.keys(locales).filter((code) => code !== "pt");

afterEach(() => {
  setLocale("en");
});

describe("held notes name the buttons the selector shows", () => {
  it("quotes the same mode names in every pack", () => {
    for (const code of PACKS) {
      setLocale(code);
      const label = (mode: string) =>
        approvalModeOptions().find((option) => option.mode === mode)!.label;

      expect(t("approval.held.undelivered").toLowerCase(), code).toContain(label("auto").toLowerCase());
      expect(t("approval.held.sandbox").toLowerCase(), code).toContain(label("full").toLowerCase());
      expect(t("approval.held.undeliveredFull").toLowerCase(), code).toContain(label("full").toLowerCase());
    }
  });

  it("resolves the labels when they are read, not when the module loads", () => {
    setLocale("pt-br");
    expect(approvalModeOptions().map((option) => option.label)).toEqual([
      "Pedir aprovação",
      "Aceitar edições automaticamente",
      "Aprovar por mim",
      "Acesso total",
      "Personalizado (config.toml)",
    ]);

    setLocale("ja");
    expect(approvalModeOptions()[2].label).toBe("自動で承認");
  });
});
