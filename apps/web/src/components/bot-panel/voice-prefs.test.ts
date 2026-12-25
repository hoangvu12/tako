import { expect, it } from "vite-plus/test";

import { callLanguageFor, callSpeedFor } from "./voice-prefs";

it("a bot's own call speed and language win; one the person never set leaves the call's global speed", () => {
  expect(callSpeedFor({}, 1.15)).toBe(1.15);
  expect(callSpeedFor({ voiceSpeed: "0.9" }, 1.15)).toBe(0.9);
  expect(callLanguageFor({})).toBeUndefined();
  expect(callLanguageFor({ voiceLanguage: "auto" })).toBeUndefined();
  expect(callLanguageFor({ voiceLanguage: "de" })).toBe("de");
});
