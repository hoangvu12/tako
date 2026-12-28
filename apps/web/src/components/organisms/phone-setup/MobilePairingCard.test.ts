import { describe, expect, it } from "vite-plus/test";

import type { MobileDevice } from "../../../../../../packages/shared/mobile-link";
import { platformLabelKey } from "./PhoneCard";
import { newDeviceSince, noRouteFix } from "./use-phone-link";

const device = (id: string, name = id): MobileDevice => ({
  id, name, platform: "ios", createdAt: 0, lastSeenAt: 0, expiresAt: 1, push: null,
});

describe("mobile workspace pairing", () => {
  it("sends a server of your own shown in the desktop window to its setup command, and this computer to Try again", () => {
    const page = globalThis as { window?: unknown };
    try {
      page.window = { takoDesktop: { app: { ownPage: false } } };
      expect(noRouteFix()).toBe("server");
      page.window = { takoDesktop: { app: { ownPage: true } } };
      expect(noRouteFix()).toBe("computer");
    } finally { delete page.window; }
  });

  it("labels the native platforms and falls back to Phone", () => {
    expect(platformLabelKey("ios")).toBe("settings.mobile.ios");
    expect(platformLabelKey("android")).toBe("settings.mobile.android");
    expect(platformLabelKey("other")).toBe("settings.mobile.phone");
    expect(platformLabelKey("unknown")).toBe("settings.mobile.phone");
  });

  it("finds the first phone paired with an empty workspace", () => {
    const phone = device("new", "My phone");
    expect(newDeviceSince([], [phone])).toBe(phone);
  });

  it("detects a new id even when its name matches an existing phone", () => {
    const phone = device("new", "phone");
    expect(newDeviceSince(["old"], [device("old", "phone"), phone])).toBe(phone);
  });

  it("ignores reordering, renames and last-seen updates", () => {
    expect(newDeviceSince(["a", "b"], [
      { ...device("b", "Renamed"), lastSeenAt: 100 }, device("a"),
    ])).toBeNull();
  });

  it("does not mistake a revoked phone for a new pairing", () => {
    expect(newDeviceSince(["a", "b"], [device("b")])).toBeNull();
    expect(newDeviceSince(["a"], [])).toBeNull();
  });

  it("reports the first new phone when several arrive together", () => {
    const first = device("first");
    expect(newDeviceSince(["old"], [device("old"), first, device("second")])).toBe(first);
  });
});
