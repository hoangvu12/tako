import { readFileSync } from "node:fs";
import { describe, expect, it } from "vite-plus/test";
import { parse } from "yaml";
import { localeChoices } from "./index";

const builder = parse(readFileSync(new URL("../../../../build/electron-builder.yml", import.meta.url), "utf8"));
const CHROMIUM_PACKS: Record<string, string[]> = {
  en: ["en-US"],
  "pt-br": ["pt-BR", "pt_BR"],
  zh: ["zh-CN", "zh_CN"],
  "zh-tw": ["zh-TW", "zh_TW"],
};

describe("the desktop packages' Chromium locales", () => {
  it.each(localeChoices.map(({ code }) => code))("keep the packs for %s", (code) => {
    expect(builder.electronLanguages).toEqual(expect.arrayContaining(CHROMIUM_PACKS[code] ?? [code]));
  });
});
