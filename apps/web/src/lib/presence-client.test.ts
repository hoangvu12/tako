import { describe, expect, it } from "vite-plus/test";

import { setLanguageChoice } from "./language-preference";
import { duePing, PRESENCE_MIN_INTERVAL_MS, presenceBody, shownLanguage } from "./presence-client";

describe("presence client", () => {
  it("sends the device's zone and the app's language", () => {
    expect(presenceBody("Asia/Kolkata", "pt-br")).toEqual({ timeZone: "Asia/Kolkata", language: "pt-br" });
    expect(presenceBody("", "en")).toEqual({ language: "en" });
    expect(presenceBody("UTC", "en", "thread-1")).toEqual({ timeZone: "UTC", language: "en", threadId: "thread-1" });
  });

  it("names the pack the app shows: the device's pick, else the server's language", () => {
    expect(shownLanguage("pt-BR")).toBe("pt-br");
    setLanguageChoice("es");
    expect(shownLanguage("pt-br")).toBe("es");
  });

  it("pings once a minute at most, and at once the first time", () => {
    expect(duePing(null, 1_000)).toBe(true);
    expect(duePing(1_000, 1_000 + PRESENCE_MIN_INTERVAL_MS - 1)).toBe(false);
    expect(duePing(1_000, 1_000 + PRESENCE_MIN_INTERVAL_MS)).toBe(true);
  });
});
