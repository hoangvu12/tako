import { describe, expect, it } from "vite-plus/test";

import { researchCredential, voiceCredential } from "./service-credentials.ts";

describe("ElevenLabs credential", () => {
  it("is the person's own key, sent only to ElevenLabs or the configured stand-in", () => {
    expect(voiceCredential("sk-own", {})).toEqual({ token: "sk-own", api: "https://api.elevenlabs.io/v1" });
    expect(voiceCredential("sk-own", { TAKO_ELEVENLABS_API: "http://127.0.0.1:9/v1" })).toEqual({ token: "sk-own", api: "http://127.0.0.1:9/v1" });
    expect(voiceCredential(undefined, {})).toBeNull();
  });
});

describe("research credential", () => {
  it("is the person's own treg key, sent straight to treg, and nothing without one", () => {
    expect(researchCredential(" treg_own ", {})).toEqual({ token: "treg_own", api: "https://treg.to" });
    expect(researchCredential("  ", {})).toBeNull();
    expect(researchCredential(undefined, {})).toBeNull();
  });

  it("sends an own key only to treg over https, or to a loopback stand-in", () => {
    expect(researchCredential("k", { TAKO_TREG_URL: "http://127.0.0.1:4300/" })?.api).toBe("http://127.0.0.1:4300");
    for (const url of ["http://evil.example.test", "ftp://treg.to", "not a url"]) expect(researchCredential("k", { TAKO_TREG_URL: url })?.api, url).toBe("https://treg.to");
  });
});
