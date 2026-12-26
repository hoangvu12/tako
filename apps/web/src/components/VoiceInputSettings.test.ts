import { describe, expect, it } from "vite-plus/test";
import type { InstanceInfo } from "@/state/store";
import { cleanupConnections, micStateFrom } from "./VoiceInputSettings";

describe("Settings > Voice", () => {
  it("offers clean-up only on connections that can write", () => {
    const base = { driverKind: "codex", displayName: "Codex", models: { default: "m", options: [] }, snapshot: { state: "available" } } as unknown as InstanceInfo;
    const instances = [
      { ...base, instanceId: "ok" },
      { ...base, instanceId: "down", snapshot: { state: "unavailable" } },
      { ...base, instanceId: "mute", capabilities: { backgroundText: false } },
    ] as InstanceInfo[];
    expect(cleanupConnections(instances).map((instance) => instance.instanceId)).toEqual(["ok"]);
  });

  it("reads the desktop's and the browser's microphone words alike", () => {
    expect(["granted", "denied", "restricted", "not-determined", "prompt", "weird", undefined].map(micStateFrom))
      .toEqual(["granted", "denied", "denied", "prompt", "prompt", "unknown", "unknown"]);
  });

  it("shows the default microphone where the platform has no permission to read (Windows)", () => {
    expect(micStateFrom("unsupported")).toBe("default");
  });
});
