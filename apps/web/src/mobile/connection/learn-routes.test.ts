import { describe, expect, it, vi } from "vite-plus/test";
import type { MobileConnectionRecord, MobileTransport } from "../../../../../packages/shared/mobile-link";
import { learnRoutes, mergedRoutes } from "./learn-routes";

const oldWifi: MobileTransport = { kind: "companion", url: "http://192.168.1.4:8810", net: "lan", priority: 200 };
const record = (via: MobileTransport[]): MobileConnectionRecord => ({
  id: "mac", environmentId: "env", label: "Mac", transport: "companion", via, sessionRef: "token.mac",
  capabilities: {} as MobileConnectionRecord["capabilities"], addedAt: 1, lastUsedAt: 1,
});
const onWifi = { kind: "bearer" as const, origin: oldWifi.url, token: "s" };

describe("a phone learning where its place is now", () => {
  it("takes the computer's new Wi-Fi address and a new https address", () => {
    const via = mergedRoutes(record([oldWifi]), {
      https: [{ kind: "https", url: "https://box.example.com" }],
      companion: [{ kind: "companion", url: "http://192.168.1.9:8810", net: "lan", priority: 200 }],
    }, { kind: "bearer", origin: "https://box.example.com", token: "s" });
    expect(via).toEqual([{ kind: "https", url: "https://box.example.com" }, { kind: "companion", url: "http://192.168.1.9:8810", net: "lan", priority: 200 }]);
  });

  it("keeps its Wi-Fi addresses when the computer did not say, and changes nothing when nothing moved", () => {
    expect(mergedRoutes(record([oldWifi]), { https: [], companion: null }, onWifi)).toBeNull();
  });

  it("drops a relay route an older pairing saved", () => {
    const relay = { kind: "relay", base: "https://relay.example", channel: "abcdefghij", token: "t", key: "k".repeat(43) } as unknown as MobileTransport;
    expect(mergedRoutes(record([relay, oldWifi]), { https: [], companion: null }, onWifi)).toEqual([oldWifi]);
  });

  it("never drops the route it just connected over", () => {
    const via = mergedRoutes(record([oldWifi]), { https: [], companion: [] }, onWifi);
    expect(via).toBeNull();
    const cloud = { ...record([]), via: undefined, transport: "https" as const, origin: "https://d1.example.com" };
    expect(mergedRoutes(cloud, { https: [], companion: null }, { kind: "bearer", origin: "https://d1.example.com", token: "s" })).toBeNull();
  });

  it("saves what the place says, and an older place without the route keeps what is saved", async () => {
    const save = vi.fn(async () => {});
    const answer = { https: [{ kind: "https", url: "https://box.example.com" }], companion: null };
    await learnRoutes(record([oldWifi]), onWifi, save, (async () => new Response(JSON.stringify(answer))) as typeof fetch);
    expect(save).toHaveBeenCalledWith("mac", [answer.https[0], oldWifi]);
    save.mockClear();
    await learnRoutes(record([oldWifi]), onWifi, save, (async () => new Response("{}", { status: 404 })) as typeof fetch);
    await learnRoutes(record([oldWifi]), onWifi, save, (async () => { throw new TypeError("offline"); }) as typeof fetch);
    await learnRoutes(record([oldWifi]), { ...onWifi, asleep: true }, save, (async () => new Response(JSON.stringify(answer))) as typeof fetch);
    expect(save).not.toHaveBeenCalled();
  });
});
