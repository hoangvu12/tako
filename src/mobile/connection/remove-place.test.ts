import { beforeEach, describe, expect, it, vi } from "vitest";
import type { MobileConnectionRecord } from "../../../shared/mobile-link";
import { webPlatform, type MobilePlatform } from "../platform";
import { removePlace } from "./remove-place";

const CONNECTIONS = "dusk.mobile.connections.v1";
const ACTIVE = "dusk.mobile.active.v1";
const record = (id: string, extra: Partial<MobileConnectionRecord> = {}): MobileConnectionRecord => ({
  id, environmentId: `env-${id}`, label: id, transport: "https", sessionRef: `token.${id}`, deviceId: `device-${id}`,
  capabilities: {} as MobileConnectionRecord["capabilities"], addedAt: 1, lastUsedAt: 1, ...extra,
});
const mac = record("mac", { transport: "relay", relay: { base: "wss://relay.example.test", channel: "mac-channel" }, lastUsedAt: 20 });
const box = record("box", { origin: "https://box.example.org", lastUsedAt: 10 });

let prefs: Map<string, string>, secrets: Map<string, string>, platform: MobilePlatform, fetcher: ReturnType<typeof vi.fn<typeof fetch>>;
const save = (records: MobileConnectionRecord[], active: string) => {
  prefs.set(CONNECTIONS, JSON.stringify(records));
  prefs.set(ACTIVE, active);
  for (const one of records) {
    secrets.set(one.sessionRef, `session-${one.id}`);
    secrets.set(`relay.${one.id}`, "{}");
    prefs.set(`dusk.mobile.push.${one.id}`, "{}");
    prefs.set(`dusk.mobile.outbox.${one.id}`, "[]");
  }
};
const saved = () => (JSON.parse(prefs.get(CONNECTIONS) ?? "[]") as MobileConnectionRecord[]).map((one) => one.id);
const leftFor = (id: string) => [secrets.has(`token.${id}`), secrets.has(`relay.${id}`), prefs.has(`dusk.mobile.push.${id}`), prefs.has(`dusk.mobile.outbox.${id}`)];

beforeEach(() => {
  prefs = new Map(); secrets = new Map();
  // each test gets its own platform object: the connection store is kept per platform
  platform = { ...webPlatform(), native: true, kind: "ios",
    prefs: { get: async (key) => prefs.get(key) ?? null, set: async (key, value) => { prefs.set(key, value); }, remove: async (key) => { prefs.delete(key); } },
    secrets: { get: async (key) => secrets.get(key) ?? null, set: async (key, value) => { secrets.set(key, value); }, remove: async (key) => { secrets.delete(key); } },
  };
  fetcher = vi.fn<typeof fetch>(async () => new Response("{}", { status: 200 }));
});

describe("removing this computer", () => {
  it("ends the pairing there and here, and opens what is left", async () => {
    save([box, mac], "box");
    expect(await removePlace(platform, "box", fetcher)).toBe("workspace");
    expect(fetcher).toHaveBeenCalledWith("https://box.example.org/api/mobile/devices/device-box", expect.objectContaining({ method: "DELETE" }));
    expect(saved()).toEqual(["mac"]);
    expect(prefs.get(ACTIVE)).toBe("mac");
    expect(leftFor("box")).toEqual([false, false, false, false]);
  });

  it("removes it here even when it can't be reached to revoke it", async () => {
    save([box], "box");
    fetcher.mockRejectedValue(new TypeError("offline"));
    expect(await removePlace(platform, "box", fetcher)).toBe("first-screen");
    expect(saved()).toEqual([]);
    expect(secrets.has("token.box")).toBe(false);
  });

  it("the last one leaves the phone on its first screen", async () => {
    save([mac], "mac");
    expect(await removePlace(platform, "mac", fetcher)).toBe("first-screen");
    expect(fetcher, "a relay-only computer has no address to ask").not.toHaveBeenCalled();
    expect(saved()).toEqual([]);
  });
});
