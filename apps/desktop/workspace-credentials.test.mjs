import { expect, it } from "vite-plus/test";

import { apiKeyPatch, sealMessageFor, withoutApiKeys } from "./workspace-credentials.mjs";

const SAVED = { xaiApiKey: "xai-secret", openaiLiveKey: "live-secret", opencodeGoApiKey: "ocg-secret", savedSecretsKey: "sealing-key", ttsKey: "" };

it("hands the server the API keys kept here, by setting, and nothing else", () => {
  expect(sealMessageFor(SAVED)?.keys).toEqual({ "xai.key": "xai-secret", "live.key": "live-secret", "opencodeGo.apiKey": "ocg-secret" });
  expect(sealMessageFor({ savedSecretsKey: "sealing-key" })).toBeNull();
});

it("drops only the API keys once they are sealed", () => {
  expect(withoutApiKeys(SAVED)).toEqual({ savedSecretsKey: "sealing-key" });
});

it("saves a key typed on the phone under its setting", () => {
  expect(apiKeyPatch("deepgramKey", "dg")).toEqual({ tts: { deepgramKey: "dg" } });
  expect(() => apiKeyPatch("savedSecretsKey", "x")).toThrow("Unsupported credential");
});
