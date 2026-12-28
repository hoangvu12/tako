import { describe, expect, it } from "vite-plus/test";
import { micStateFrom } from "./VoiceInputSettings";

describe("Settings > Voice", () => {
  it("reads the desktop's and the browser's microphone words alike", () => {
    expect(["granted", "denied", "restricted", "not-determined", "prompt", "weird", undefined].map(micStateFrom))
      .toEqual(["granted", "denied", "denied", "prompt", "prompt", "unknown", "unknown"]);
  });

  it("shows the default microphone where the platform has no permission to read (Windows)", () => {
    expect(micStateFrom("unsupported")).toBe("default");
  });
});
