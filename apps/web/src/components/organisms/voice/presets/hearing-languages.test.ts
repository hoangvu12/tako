import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { languagesIn, languagesToAdd } from "./hearing-languages";

const MISSING = { phase: "missing" } as const, READY = { phase: "ready" } as const;
const files = (here: readonly string[] = []) => [["en", "es"], ["en", "ru"], ["vi"], ["da", "nb"]].map((languages) => {
  const id = languages.join("-");
  return { id, languages, bytes: 33_000_000, state: here.includes(id) ? READY : MISSING };
});
const offered = (here?: readonly string[], locale = "en") => languagesToAdd(files(here), locale).map(({ name, file }) => `${name}: ${file.id}`);

afterEach(() => { vi.unstubAllGlobals(); });

describe("the languages of a model that downloads them one by one", () => {
  it("are offered by name, each once, with the first file that holds it", () => {
    expect(offered()).toEqual(["Danish: da-nb", "English: en-es", "Norwegian Bokmål: da-nb", "Russian: en-ru", "Spanish: en-es", "Vietnamese: vi"]);
  });

  it("are not offered again once any file on this computer holds them", () => {
    expect(offered(["en-ru"])).toEqual(["Danish: da-nb", "Norwegian Bokmål: da-nb", "Spanish: en-es", "Vietnamese: vi"]);
    expect(offered(["en-es", "vi"])).toEqual(["Danish: da-nb", "Norwegian Bokmål: da-nb", "Russian: en-ru"]);
  });

  it("are named in the app's language", () => {
    expect(offered(["en-es", "en-ru", "da-nb"], "vi")).toEqual(["Tiếng Việt: vi"]);
    expect(languagesIn({ languages: ["en", "es"] }, "de")).toBe("Englisch, Spanisch");
  });

  it("are never shown as a code where the browser has no name for Bashkir", () => {
    vi.stubGlobal("Intl", { ...Intl, ListFormat: Intl.ListFormat, DisplayNames: class { of(code: string) { return code === "ba" ? undefined : "Tatar"; } } });
    expect(languagesIn({ languages: ["tt", "ba"] }, "en")).toBe("Tatar, Bashkir");
  });
});
