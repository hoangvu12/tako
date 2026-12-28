import { describe, expect, it } from "vite-plus/test";

import type { LocalModelState } from "../../../packages/shared/voice-services.ts";
import { TINYASR } from "./shelf.ts";
import { fileToHearWith } from "./tinyasr-languages.ts";

const HALF_WAY = { phase: "downloading", received: 1 } as const, READY = { phase: "ready" } as const;
const filesWith = (here: Readonly<Record<string, LocalModelState>> = {}) => TINYASR.map(({ id, languages }) => ({ id, languages, state: here[id] ?? { phase: "missing" as const } }));
const fileFor = (ofCalls: string, ofTheApp?: string, here?: Readonly<Record<string, LocalModelState>>) => fileToHearWith({ ofCalls, ofTheApp }, filesWith(here))?.id;

describe("the TinyASR file a call hears with", () => {
  it("holds the language set for calls", () => {
    expect(fileFor("vi", "de")).toBe("tinyasr-vi");
    expect(fileFor("es-MX", "de")).toBe("tinyasr-en-es-it-pt");
    expect(fileFor("zh-TW")).toBe("tinyasr-zh-hans-zh-hant");
  });

  it("holds the app's language when calls take whatever is spoken", () => {
    expect(fileFor("auto", "vi")).toBe("tinyasr-vi");
  });

  it("is the English one where the language has no file or none is known", () => {
    for (const file of [fileFor("ca", "vi"), fileFor("auto", "ca"), fileFor("auto")]) expect(file).toBe("tinyasr-en-es-it-pt");
  });

  it("is any that is here or on its way when calls take whatever is spoken", () => {
    expect(fileFor("auto", "vi", { "tinyasr-ja": READY })).toBe("tinyasr-ja");
    expect(fileFor("auto", "vi", { "tinyasr-ja": HALF_WAY })).toBe("tinyasr-ja");
    expect(fileFor("auto", "vi", { "tinyasr-ja": READY, "tinyasr-vi": READY })).toBe("tinyasr-vi");
    expect(fileFor("vi", "en", { "tinyasr-ja": READY })).toBe("tinyasr-vi");
  });

  it("is one that is here or on its way, when several files hold the language", () => {
    expect(fileFor("en", "en", { "tinyasr-en-ru-uk": READY })).toBe("tinyasr-en-ru-uk");
    expect(fileFor("en", "en", { "tinyasr-en-ru-uk": HALF_WAY })).toBe("tinyasr-en-ru-uk");
    expect(fileFor("en", "en", { "tinyasr-en-ru-uk": HALF_WAY, "tinyasr-en-km": READY })).toBe("tinyasr-en-km");
  });
});
