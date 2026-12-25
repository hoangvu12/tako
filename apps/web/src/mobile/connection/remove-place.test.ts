import { beforeEach, describe, expect, it, vi } from "vite-plus/test";
import type { MobileConnectionRecord } from "../../../../../packages/shared/mobile-link";
import { webPlatform, type MobilePlatform } from "../platform";
import { removePlace } from "./remove-place";

const CONNECTIONS = "tako.mobile.connections.v1";
const ACTIVE = "tako.mobile.active.v1";
const record = (id: string, extra: Partial<MobileConnectionRecord> = {}): MobileConnectionRecord => ({
  id, environmentId: `env-${id}`, label: id, transport: "https", sessionRef: `token.${id}`, deviceId: `device-${id}`,
  capabilities: {} as MobileConnectionRecord["capabilities"], addedAt: 1, lastUsedAt: 1, ...extra,
});
const mac = record("mac", { transport: "companion", origin: "http://192.168.1.20:8790", lastUsedAt: 20 });
const box = record("box", { origin: "https://box.example.org", lastUsedAt: 10 });

let prefs: Map<string, string>, secrets: Map<string, string>, platform: MobilePlatform, fetcher: ReturnType<typeof vi.fn<typeof fetch>>;
const save = (records: MobileConnectionRecord[], active: string) => {
  prefs.set(CONNECTIONS, JSON.stringify(records));
  prefs.set(ACTIVE, active);
  for (const one of records) {
    secrets.set(one.sessionRef, `session-${one.id}`);
    prefs.set(`tako.mobile.push.${one.id}`, "{}");
    prefs.set(`tako.mobile.outbox.${one.id}`, "[]");
  }
};
const saved = () => (JSON.parse(prefs.get(CONNECTIONS) ?? "[]") as MobileConnectionRecord[]).map((one) => one.id);
const leftFor = (id: string) => [secrets.has(`token.${id}`), prefs.has(`tako.mobile.push.${id}`), prefs.has(`tako.mobile.outbox.${id}`)];

beforeEach(() => {
  prefs = new Map(); secrets = new Map();
  platform = { ...webPlatform(), native: true, kind: "android",
    prefs: { get: async (key) => prefs.get(key) ?? null, set: async (key, value) => { prefs.set(key, value); }, remove: async (key) => { prefs.delete(key); } },
    secrets: { get: async (key) => secrets.get(key) ?? null, set: async (key, value) => { secrets.set(key, value); }, remove: async (key) => { secrets.delete(key); } },
  };
  fetcher = vi.fn<typeof fetch>(async () => new Response("{}", { status: 200 }));
});

describe("removing this computer", () => {
  it("ends the pairing there and here, and opens what is left", async () => {
    save([box, mac], "box");
    await removePlace(platform, "box", fetcher);
    expect(fetcher).toHaveBeenCalledWith("https://box.example.org/api/mobile/devices/device-box", expect.objectContaining({ method: "DELETE" }));
    expect(saved()).toEqual(["mac"]);
    expect(prefs.get(ACTIVE)).toBe("mac");
    expect(leftFor("box")).toEqual([false, false, false]);
  });

  it("removes it here even when it can't be reached to revoke it", async () => {
    save([box], "box");
    fetcher.mockRejectedValue(new TypeError("offline"));
    await removePlace(platform, "box", fetcher);
    expect(saved()).toEqual([]);
    expect(prefs.has(ACTIVE)).toBe(false);
    expect(secrets.has("token.box")).toBe(false);
  });

  it("the last one leaves the phone on its first screen", async () => {
    save([mac], "mac");
    await removePlace(platform, "mac", fetcher);
    expect(fetcher, "a computer reached only over plain http is never sent its token").not.toHaveBeenCalled();
    expect(saved()).toEqual([]);
    expect(prefs.has(ACTIVE)).toBe(false);
  });
});
