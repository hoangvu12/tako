import { afterEach, describe, expect, it, vi } from "vitest";
import { mobileLinkUrl, pairingFromPayload, type MobileLinkPayload, type MobilePairingPayload, type MobileRedeemResponse } from "../../../shared/mobile-link";
import type { MobilePlatform } from "../platform";
import { connectToWorkspace, createConnectionStore, PlaceGoneError } from "./connections";
import { LINK_DEADLINE_MS, linkDeadline, PairError, pairError, pairingLinkIsNewer, parseTypedPairing, readScanned, redeemPairing } from "./pair";
import { MOBILE_LINK_VERSION, pairingQrLink, universalSignInLink } from "../../../shared/mobile-link";
import { installAbortSignalAny } from "../abort-any";
import { registerPushForConnection } from "./push";
import { outboxKey } from "./active";

const credential = `omb_pair_${"a".repeat(43)}`;
const payload: MobilePairingPayload = { v: 1, transport: "https", origin: "https://workspace.test", credential };

function fakePlatform() {
  const preferences = new Map<string, string>();
  const secrets = new Map<string, string>();
  const storage = (values: Map<string, string>) => ({
    get: async (key: string) => values.get(key) ?? null,
    set: async (key: string, value: string) => { values.set(key, value); },
    remove: async (key: string) => { values.delete(key); },
  });
  const platform: MobilePlatform = { kind: "ios", native: true, prefs: storage(preferences), secrets: storage(secrets), deviceName: () => "Test phone", haptic() {}, openExternal: async () => {}, appVersion: "test" };
  return { platform, preferences, secrets };
}
const response = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("typed pairing", () => {
  it("parses phone links and 12-character workspace codes without inventing credentials", () => {
    expect(parseTypedPairing(`duskbot://pair?address=https%3A%2F%2Fworkspace.test&token=${credential}`)).toMatchObject(payload);
    expect(parseTypedPairing("workspace.test abcd1234efgh")).toEqual({ ...payload, v: 1, credential: "", code: "ABCD1234EFGH" });
    // the desktop's qr is an https link, and the app's own scanner reads it too
    expect(parseTypedPairing(`https://dusk.bot/m/pair#address=https%3A%2F%2Fworkspace.test&token=${credential}`)).toMatchObject(payload);
    expect((parseTypedPairing(" https://workspace.test:8443 ABCD1234EFGH ") as MobilePairingPayload)?.origin).toBe("https://workspace.test:8443");
  });

  it("reads a server's own browser sign-in QR (https://host/pair#code=), which the phone redeems with that server", () => {
    const browserQr = { v: 1, transport: "https", origin: "https://dusk.example.test", credential: "", code: "ABCDEFGHJKLM" };
    expect(parseTypedPairing("https://dusk.example.test/pair#code=ABCD-EFGH-JKLM")).toEqual(browserQr);
    expect(readScanned(" https://dusk.example.test:8443/pair#code=abcdefghjklm ")).toEqual({ kind: "pair", payload: { ...browserQr, origin: "https://dusk.example.test:8443" } });
  });

  it.each(["http://dusk.example.test/pair#code=ABCD-EFGH-JKLM", "https://person:secret@dusk.example.test/pair#code=ABCD-EFGH-JKLM", "https://dusk.example.test/elsewhere#code=ABCD-EFGH-JKLM",
    "https://dusk.example.test/pair?next=1#code=ABCD-EFGH-JKLM", "https://dusk.example.test/pair#code=ABCD", "https://dusk.example.test/pair#token=ABCD-EFGH-JKLM"])("rejects the browser QR look-alike %s", (input) => {
    expect(parseTypedPairing(input)).toBeNull();
  });

  it.each(["workspace.test 123456", "http://workspace.test ABCD1234EFGH", "https://person:secret@workspace.test ABCD1234EFGH", "https://workspace.test/path ABCD1234EFGH", "https://workspace.test?query ABCD1234EFGH", "https://workspace.test#fragment ABCD1234EFGH", "https://workspace.test\\elsewhere ABCD1234EFGH", "duskbot://pair?address=workspace.test", "unrelated text"])("rejects %s", (input) => {
    expect(parseTypedPairing(input)).toBeNull();
  });
});

describe("pairing exchange", () => {
  it.each([
    [400, {}, "invalid"], [400, { error: "pairing expired" }, "expired"], [410, {}, "expired"],
    [409, {}, "used"], [401, {}, "refused"], [403, {}, "refused"], [503, {}, "unreachable"],
    [401, { error: "pairing code is wrong or has expired; create a new one on the server" }, "expired"],
    [403, { error: "Phones sign in to this workspace through its own sign-in.", code: "sign_in_instead" }, "sign-in"], [429, {}, "limited"],
  ])("maps HTTP %s to %s", async (status, body, code) => {
    vi.stubGlobal("fetch", vi.fn().mockImplementation(async () => response(body, status)));
    await expect(redeemPairing(payload, fakePlatform().platform)).rejects.toMatchObject({ name: "PairError", code, message: `mobile.pair.${code}` });
  });

  it("reuses the persisted attempt after a network drop and discovers capabilities", async () => {
    const { platform, preferences, secrets } = fakePlatform();
    const fetcher = vi.fn<typeof fetch>().mockRejectedValueOnce(new TypeError("offline"))
      .mockImplementationOnce(async () => response({ token: "test-token", serverName: "Studio" }, 201))
      .mockImplementationOnce(async () => response({ environmentId: "studio", scopes: ["admin"], id: "session-1" }));
    vi.stubGlobal("fetch", fetcher);
    await expect(redeemPairing(payload, platform)).rejects.toMatchObject({ code: "unreachable" });
    const result = await redeemPairing(payload, platform);
    const first = JSON.parse(String(fetcher.mock.calls[0][1]?.body));
    const retry = JSON.parse(String(fetcher.mock.calls[1][1]?.body));
    expect(first.pairRequestId).toBe(retry.pairRequestId);
    expect(first).toMatchObject({ credential, deviceName: "Test phone" });
    expect([...preferences.keys()]).toEqual([expect.stringMatching(/^dusk\.mobile\.pairAttempt\.[a-f0-9]{12}$/)]);
    expect([...preferences.values()]).not.toContain(credential);
    expect(result.record).toMatchObject({ label: "Studio", environmentId: "studio", sessionId: "session-1", capabilities: { computerControl: true, routines: true, notifications: true, settingsWrite: true, openOnDesktop: false } });
    expect(result.record.sessionRef).toBe(`token.${result.record.id}`);
    expect(secrets.size).toBe(0);
    expect(fetcher.mock.calls[2]).toEqual(["https://workspace.test/api/auth/session", expect.objectContaining({ headers: { Authorization: "Bearer test-token" }, credentials: "omit", redirect: "error" })]);
  });

  it("sends typed codes without credential and separates attempts for different codes", async () => {
    const { platform } = fakePlatform();
    const fetcher = vi.fn<typeof fetch>().mockImplementation(async (url) => String(url).endsWith("/api/pair") ? response({ token: "test" }) : response({}));
    vi.stubGlobal("fetch", fetcher);
    const typed = parseTypedPairing("workspace.test ABCD1234EFGH") as MobilePairingPayload;
    await redeemPairing(typed, platform);
    await redeemPairing({ ...typed, code: "ABCD1234EFGJ" }, platform);
    const first = JSON.parse(String(fetcher.mock.calls[0][1]?.body));
    const second = JSON.parse(String(fetcher.mock.calls[2][1]?.body));
    expect(first).not.toHaveProperty("credential");
    expect(first.code).toBe("ABCD1234EFGH");
    expect(second.pairRequestId).not.toBe(first.pairRequestId);
  });

  it("refuses a mismatched environment", async () => {
    vi.stubGlobal("fetch", vi.fn().mockImplementationOnce(async () => response({ token: "test" })).mockImplementationOnce(async () => response({ environmentId: "different" })));
    await expect(redeemPairing({ ...payload, environmentId: "expected" }, fakePlatform().platform)).rejects.toMatchObject({ code: "mismatch" });
  });

  it.each([403, 404])("tolerates companion session HTTP %s without inventing privileges", async (status) => {
    vi.stubGlobal("fetch", vi.fn().mockImplementationOnce(async () => response({ token: "test", device: { id: "phone" } })).mockImplementationOnce(async () => response({ scopes: ["admin"] }, status)));
    const { record } = await redeemPairing({ ...payload, transport: "companion", origin: "http://companion.test:8810" }, fakePlatform().platform);
    expect(record.environmentId).toBe("http://companion.test:8810");
    expect(record.capabilities).toEqual({ chat: true, uploads: true, computerView: true, computerControl: false, routines: false, settingsWrite: false, notifications: false, openOnDesktop: false });
  });

  it("uses explicit companion capabilities", async () => {
    vi.stubGlobal("fetch", vi.fn().mockImplementationOnce(async () => response({ token: "test", capabilities: { routines: true } })).mockImplementationOnce(async () => response({ capabilities: { computerControl: true } })));
    const { record } = await redeemPairing({ ...payload, transport: "companion" }, fakePlatform().platform);
    expect(record.capabilities).toMatchObject({ routines: true, computerControl: true, notifications: false });
  });

  it("refuses invalid and expired payloads without contacting a server", async () => {
    const fetcher = vi.fn();
    vi.stubGlobal("fetch", fetcher);
    const { platform } = fakePlatform();
    await expect(redeemPairing({ ...payload, expiresAt: Date.now() - 11 * 60_000 }, platform)).rejects.toMatchObject({ code: "expired" });
    await expect(redeemPairing({ ...payload, origin: "https://workspace.test/path" }, platform)).rejects.toMatchObject({ code: "invalid" });
    await expect(redeemPairing({ ...payload, credential: "placeholder" }, platform)).rejects.toMatchObject({ code: "invalid" });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("leaves a grant that only just ended by the phone's clock for the desktop to judge", async () => {
    const fetcher = vi.fn().mockImplementation(async () => response({}, 410));
    vi.stubGlobal("fetch", fetcher);
    await expect(redeemPairing({ ...payload, expiresAt: Date.now() - 8 * 60_000 }, fakePlatform().platform)).rejects.toMatchObject({ code: "expired" });
    expect(fetcher).toHaveBeenCalled();
  });
});

describe("connection storage", () => {
  it("keeps tokens out of prefs, replaces matching workspaces and removes secure entries", async () => {
    vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockImplementation(async (url) => String(url).endsWith("/api/pair") ? response({ token: "sensitive-test-token" }) : response({ environmentId: "work" })));
    const { platform, preferences, secrets } = fakePlatform();
    const { record, token } = await redeemPairing(payload, platform);
    const store = createConnectionStore(platform);
    await store.save(record, token);
    expect(await store.active()).toEqual({ record, token });
    expect(JSON.stringify([...preferences.values()])).not.toContain(token);
    expect(secrets.get(`token.${record.id}`)).toBe(token);
    const replacement = { ...record, id: "replacement", sessionRef: "ignored" };
    await store.save(replacement, "replacement-secret");
    expect(await store.list()).toHaveLength(1);
    expect(secrets.has(record.sessionRef)).toBe(false);
    expect((await store.active())?.record.sessionRef).toBe("token.replacement");
    await store.touch("replacement");
    await store.remove("replacement");
    expect(await store.active()).toBeNull();
    expect(await store.list()).toEqual([]);
    expect(secrets.size).toBe(0);
  });
});

function v2Payload(): MobileLinkPayload {
  return {
    v: 2, workspace: { name: "Studio", environmentId: "studio", kind: "vps" },
    grant: { id: "grant-id", secret: credential, expiresAt: Date.now() + 60_000 },
    via: [{ kind: "https", url: "https://workspace.test" }],
  };
}
function v2Answer(): MobileRedeemResponse {
  return {
    token: "dusk_sess_test", workspace: { name: "Studio", environmentId: "studio", kind: "vps" }, scopes: ["client", "admin"],
    device: { id: "device-1", name: "Test phone", platform: "ios", createdAt: 1, lastSeenAt: 1, expiresAt: 1000, push: null },
  };
}

describe("v2 pairing", () => {
  it("says a link from a newer app apart from a broken one", () => {
    const newer = { ...v2Payload(), v: MOBILE_LINK_VERSION + 1 } as unknown as MobileLinkPayload;
    const link = mobileLinkUrl(newer);
    // The phone refuses it, and can say why: the link is from a newer app, not a broken code.
    expect(parseTypedPairing(link)).toBeNull();
    expect(pairingLinkIsNewer(link)).toBe(true);
    expect(pairingLinkIsNewer(mobileLinkUrl(v2Payload()))).toBe(false);
    expect(pairingLinkIsNewer("not a link")).toBe(false);
  });

  it("accepts the deep link, and a bare code is no pairing", () => {
    const source = v2Payload();
    expect(parseTypedPairing(mobileLinkUrl(source))).toEqual(pairingFromPayload(source));
    for (const code of ["abcd-efgh-2345", "ABCD EFGH 2345", "abcdefgh2345"]) expect(parseTypedPairing(code)).toBeNull();
  });

  it("drops a relay route from a link and pairs over its https address", async () => {
    const withRelay = { ...v2Payload(), via: [{ kind: "relay", base: "https://relay.example", channel: "abcdefghij", token: "t", key: "k".repeat(43) }, ...v2Payload().via] } as unknown as MobileLinkPayload;
    const pairing = parseTypedPairing(mobileLinkUrl(withRelay)) as MobilePairingPayload;
    expect(pairing.via).toEqual([{ kind: "https", url: "https://workspace.test" }]);
    const fetcher = vi.fn<typeof fetch>().mockImplementation(async () => response(v2Answer()));
    vi.stubGlobal("fetch", fetcher);
    const { record } = await redeemPairing(pairing, fakePlatform().platform);
    expect(fetcher.mock.calls.map(([url]) => url)).toEqual(["https://workspace.test/api/mobile/redeem"]);
    expect(record).toMatchObject({ transport: "https", origin: "https://workspace.test" });
  });

  it("persists an attempt before sending, then reuses it after a lost reply", async () => {
    const { platform, preferences, secrets } = fakePlatform();
    const source = pairingFromPayload(v2Payload());
    const fetcher = vi.fn<typeof fetch>().mockImplementation(async () => {
      expect(preferences.get("dusk.mobile.attempt.grant-id")).toBeTruthy();
      throw new TypeError("lost response");
    });
    vi.stubGlobal("fetch", fetcher);
    await expect(redeemPairing(source, platform)).rejects.toMatchObject({ code: "unreachable" });
    fetcher.mockImplementationOnce(async () => response(v2Answer()));
    const result = await redeemPairing(source, platform);
    const first = JSON.parse(String(fetcher.mock.calls[0][1]?.body));
    const second = JSON.parse(String(fetcher.mock.calls[1][1]?.body));
    expect(second).toEqual(first);
    expect(first).toMatchObject({ secret: credential, device: { name: "Test phone", platform: "ios", app: "test" } });
    expect(fetcher.mock.calls[1][0]).toBe("https://workspace.test/api/mobile/redeem");
    expect(result.record).toMatchObject({ id: first.attemptId, transport: "https", origin: "https://workspace.test", environmentId: "studio", label: "Studio", deviceId: "device-1", via: source.via, capabilities: { settingsWrite: true, notifications: true } });
    expect(secrets.size).toBe(0);
  });

  it("sends this install's own id with every pairing, the same one each time, kept in its preferences", async () => {
    const { platform, preferences } = fakePlatform();
    const fetcher = vi.fn<typeof fetch>().mockImplementation(async () => response(v2Answer()));
    vi.stubGlobal("fetch", fetcher);
    await redeemPairing(pairingFromPayload(v2Payload()), platform);
    await redeemPairing(pairingFromPayload({ ...v2Payload(), grant: { ...v2Payload().grant, id: "grant-two" } }), platform);
    const [first, second] = fetcher.mock.calls.map((call) => JSON.parse(String(call[1]?.body)).device.install);
    expect(first).toMatch(/^[0-9a-f-]{36}$/);
    expect(second).toBe(first);
    expect(preferences.get("dusk.mobile.install")).toBe(first);
  });

  it("times a grant that says when it was issued on the phone's own clock, so a computer an hour slow still pairs", async () => {
    const { platform, preferences } = fakePlatform();
    const fetcher = vi.fn<typeof fetch>().mockImplementation(async () => response(v2Answer()));
    vi.stubGlobal("fetch", fetcher);
    const slow = Date.now() - 60 * 60_000;
    const late = pairingFromPayload({ ...v2Payload(), grant: { ...v2Payload().grant, issuedAt: slow, expiresAt: slow + 10 * 60_000 } });
    expect(late.issuedAt).toBe(slow);
    await expect(redeemPairing(late, platform)).resolves.toMatchObject({ token: expect.any(String) });
    expect(fetcher).toHaveBeenCalled();
    fetcher.mockClear();
    preferences.set("dusk.mobile.grantSeen.grant-id", String(Date.now() - 11 * 60_000));
    await expect(redeemPairing(late, platform)).rejects.toMatchObject({ code: "expired" });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("stops on the first HTTP answer, including a refusal", async () => {
    const source = { ...v2Payload(), via: [{ kind: "https", url: "https://workspace.test" }, { kind: "companion", url: "http://mac.test:8810", net: "lan", priority: 1 }] } as MobileLinkPayload;
    const fetcher = vi.fn().mockImplementation(async () => response({}, 401));
    vi.stubGlobal("fetch", fetcher);
    await expect(redeemPairing(pairingFromPayload(source), fakePlatform().platform)).rejects.toMatchObject({ code: "refused" });
    expect(fetcher).toHaveBeenCalledOnce();
  });

  it("goes on to the next route when a server's https address answers 5xx (a Cloudflare tunnel that is not connected)", async () => {
    const source = { ...v2Payload(), via: [{ kind: "https", url: "https://workspace.test" }, { kind: "companion", url: "http://mac.test:8810", net: "lan", priority: 1 }] } as MobileLinkPayload;
    for (const status of [502, 530]) {
      vi.stubGlobal("fetch", vi.fn(async (url: string) => url.startsWith("https://workspace.test") ? new Response("error code: 1033", { status }) : response(v2Answer())));
      const { record } = await redeemPairing(pairingFromPayload(source), fakePlatform().platform);
      expect(record.transport).toBe("companion");
    }
    vi.stubGlobal("fetch", vi.fn(async () => response({}, 502)));
    await expect(redeemPairing(pairingFromPayload(source), fakePlatform().platform)).rejects.toMatchObject({ code: "unreachable" });
  });

  it("uses the native companion route with limited capabilities, push included", async () => {
    const source = { ...v2Payload(), via: [{ kind: "companion", url: "http://mac.test:8810", net: "lan", priority: 1 }] } as MobileLinkPayload;
    vi.stubGlobal("fetch", vi.fn().mockImplementation(async () => response({ ...v2Answer(), scopes: ["client"] })));
    const { record } = await redeemPairing(pairingFromPayload(source), fakePlatform().platform);
    expect(record).toMatchObject({ transport: "companion", origin: "http://mac.test:8810", capabilities: { chat: true, computerView: true, computerControl: false, routines: false, notifications: true, settingsWrite: false } });
  });
});

describe("workspace reconnect", () => {
  async function saved() {
    const fixture = fakePlatform();
    vi.stubGlobal("fetch", vi.fn().mockImplementation(async () => response(v2Answer())));
    const result = await redeemPairing(pairingFromPayload(v2Payload()), fixture.platform);
    return { ...fixture, ...result };
  }

  it("treats a 401 on any route as revoked and stops fallback", async () => {
    const { record, token, platform } = await saved();
    record.via = [{ kind: "https", url: "https://workspace.test" }, { kind: "companion", url: "http://mac.test:8810", net: "lan", priority: 1 }];
    const fetcher = vi.fn().mockImplementation(async () => response({}, 401));
    vi.stubGlobal("fetch", fetcher);
    await expect(connectToWorkspace(record, token, platform, new AbortController().signal)).rejects.toMatchObject({ code: "refused" });
    expect(fetcher).toHaveBeenCalledOnce();
  });

  it("walks past a relay route an older pairing saved", async () => {
    const { record, token, platform } = await saved();
    record.via = [{ kind: "relay", base: "https://relay.example", channel: "abcdefghij", token: "t", key: "k".repeat(43) } as unknown as NonNullable<typeof record.via>[number], { kind: "https", url: "https://workspace.test" }];
    const fetcher = vi.fn().mockImplementation(async () => response({}));
    vi.stubGlobal("fetch", fetcher);
    expect(await connectToWorkspace(record, token, platform, new AbortController().signal)).toEqual({ kind: "bearer", origin: "https://workspace.test", token });
    expect(fetcher.mock.calls.map(([url]) => url)).toEqual(["https://workspace.test/api/auth/session"]);
  });

  it.each([403, 404])("accepts HTTP %s from a companion after pairing has validated the token", async (status) => {
    const { record, token, platform } = await saved();
    record.via = [{ kind: "companion", url: "http://mac.test:8810", net: "lan", priority: 1 }];
    vi.stubGlobal("fetch", vi.fn().mockImplementation(async () => response({}, status)));
    expect(await connectToWorkspace(record, token, platform, new AbortController().signal)).toEqual({
      kind: "bearer", origin: "http://mac.test:8810", token,
    });
  });

  it.each([403, 404])("does not accept HTTP %s from a regular workspace route", async (status) => {
    const { record, token, platform } = await saved();
    record.via = [{ kind: "https", url: "https://workspace.test" }];
    vi.stubGlobal("fetch", vi.fn().mockImplementation(async () => response({}, status)));
    await expect(connectToWorkspace(record, token, platform, new AbortController().signal)).rejects.toMatchObject({ code: "unreachable" });
  });

  it("keeps a 401 authoritative even if closing its body fails", async () => {
    const { record, token, platform } = await saved();
    const body = new ReadableStream({ cancel() { throw new Error("connection lost"); } });
    const fetcher = vi.fn().mockResolvedValue(new Response(body, { status: 401 }));
    vi.stubGlobal("fetch", fetcher);
    await expect(connectToWorkspace(record, token, platform, new AbortController().signal)).rejects.toMatchObject({ code: "refused" });
    expect(fetcher).toHaveBeenCalledOnce();
  });

  it("opens a dusk cloud whose edge says it sleeps instead of calling it unreachable: no read could ever wake it", async () => {
    const { record, token, platform } = await saved();
    record.via = [{ kind: "https", url: "https://workspace.test" }];
    const asleep = () => new Response("asleep", { status: 503, headers: { "x-dusk-cloud-power": "asleep", "retry-after": "5" } });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(asleep()));
    expect(await connectToWorkspace(record, token, platform, new AbortController().signal)).toEqual({ kind: "bearer", origin: "https://workspace.test", token, asleep: true });
    // a plain outage is still unreachable
    vi.stubGlobal("fetch", vi.fn().mockImplementation(async () => response({}, 503)));
    await expect(connectToWorkspace(record, token, platform, new AbortController().signal)).rejects.toMatchObject({ code: "unreachable" });
  });

  it("says a dusk cloud whose edge answers gone was deleted, never unreachable or unpaired", async () => {
    const { record, token, platform } = await saved();
    record.via = [{ kind: "https", url: "https://workspace.test" }];
    const gone = () => new Response("This dusk bot was deleted.", { status: 410, headers: { "x-dusk-cloud-power": "gone" } });
    vi.stubGlobal("fetch", vi.fn().mockImplementation(async () => gone()));
    await expect(connectToWorkspace(record, token, platform, new AbortController().signal)).rejects.toBeInstanceOf(PlaceGoneError);
    // a 410 without the edge's word is no more than a failed route
    vi.stubGlobal("fetch", vi.fn().mockImplementation(async () => response({}, 410)));
    await expect(connectToWorkspace(record, token, platform, new AbortController().signal)).rejects.toMatchObject({ code: "unreachable" });
  });

  it("falls back after a server failure and stops after a successful companion check", async () => {
    const { record, token, platform } = await saved();
    record.via = [{ kind: "https", url: "https://workspace.test" }, { kind: "companion", url: "http://mac.test:8810", net: "lan", priority: 1 }];
    vi.stubGlobal("fetch", vi.fn().mockImplementationOnce(async () => response({}, 503)).mockImplementationOnce(async () => response({})));
    expect(await connectToWorkspace(record, token, platform, new AbortController().signal)).toEqual({ kind: "bearer", origin: "http://mac.test:8810", token });
  });

  it("opens on the computer's wi-fi at once while a secure access route and a tailnet name never answer", async () => {
    const { record, token, platform } = await saved();
    record.via = [
      { kind: "companion", url: "https://mac.access.test", net: "hosted", priority: 0 },
      { kind: "companion", url: "http://mac.tail.ts.net:8810", net: "tailnet", priority: 100 },
      { kind: "companion", url: "http://192.168.1.20:8810", net: "lan", priority: 200 },
    ];
    const hung: string[] = [];
    vi.stubGlobal("fetch", vi.fn((url: string, init: RequestInit) => url.startsWith("http://192.168.1.20")
      ? Promise.resolve(response({}))
      : new Promise((_, reject) => init.signal!.addEventListener("abort", () => { hung.push(url); reject(new DOMException("aborted", "AbortError")); }))));
    const started = Date.now();
    expect(await connectToWorkspace(record, token, platform, new AbortController().signal)).toEqual({ kind: "bearer", origin: "http://192.168.1.20:8810", token });
    expect(Date.now() - started).toBeLessThan(2_000);
    expect(hung).toHaveLength(2);
  });

  function deletedShelves() {
    const deleted: string[] = [];
    vi.stubGlobal("indexedDB", { deleteDatabase(name: string) {
      deleted.push(name);
      const req = {} as IDBOpenDBRequest;
      queueMicrotask(() => req.onsuccess?.(new Event("success")));
      return req;
    } });
    return deleted;
  }

  it("leaves no unsent messages or saved chats of a removed workspace on the phone", async () => {
    const { record, token, platform, preferences } = await saved();
    const deleted = deletedShelves();
    const store = createConnectionStore(platform);
    await store.save(record, token);
    preferences.set(outboxKey(record.id), "[]");
    await store.remove(record.id);
    expect(preferences.has(outboxKey(record.id))).toBe(false);
    expect(deleted).toEqual([`dusk-transcripts.${record.id}`]);
  });

  it("keeps what was written offline when the same installation is linked again, and drops the old link's chats", async () => {
    const { record, token, platform, preferences } = await saved();
    const deleted = deletedShelves();
    const store = createConnectionStore(platform);
    await store.save(record, token);
    preferences.set(outboxKey(record.id), "[\"held\"]");
    const again = { ...record, id: `${record.id}-again`, sessionRef: `token.${record.id}-again` };
    await store.save(again, "token-2");
    expect(preferences.has(outboxKey(record.id))).toBe(false);
    expect(preferences.get(outboxKey(again.id))).toBe("[\"held\"]");
    expect(deleted).toEqual([`dusk-transcripts.${record.id}`]);
  });

  it("replaces a dusk cloud linked again at its new address, and keeps two places that only share an address fallback", async () => {
    const { record, token, platform, preferences } = await saved();
    deletedShelves();
    const store = createConnectionStore(platform);
    const cloud = { ...record, transport: "https" as const, origin: "https://old.dusk.bot", environmentId: "env-cloud", via: undefined };
    await store.save(cloud, token);
    preferences.set(outboxKey(cloud.id), "[\"held\"]");
    const moved = { ...cloud, id: `${cloud.id}-moved`, sessionRef: `token.${cloud.id}-moved`, origin: "https://new.dusk.bot" };
    await store.save(moved, "token-2");
    expect((await store.list()).map((one) => one.origin)).toEqual(["https://new.dusk.bot"]);
    expect(preferences.get(outboxKey(moved.id))).toBe("[\"held\"]");
    const bare = { ...cloud, id: "bare-a", sessionRef: "token.bare-a", origin: "https://a.example", environmentId: "https://a.example" };
    await store.save(bare, "token-3");
    await store.save({ ...bare, id: "bare-b", sessionRef: "token.bare-b", origin: "https://b.example" }, "token-4");
    expect((await store.list()).map((one) => one.id)).toEqual([moved.id, "bare-a", "bare-b"]);
  });
});

describe("push registration", () => {
  async function fixture() {
    const { platform, preferences } = fakePlatform();
    vi.stubGlobal("fetch", vi.fn().mockImplementation(async () => response(v2Answer())));
    const { record, token } = await redeemPairing(pairingFromPayload(v2Payload()), platform);
    await createConnectionStore(platform).save(record, token);
    platform.registerPush = vi.fn().mockResolvedValue({ platform: "apns", token: "push-device-token" });
    const registered = { push: "apns" as string | null };
    const fetcher = vi.fn(async (path: string) => response(path === "/api/mobile/device" ? { device: { push: registered.push } } : { ok: true }));
    vi.stubGlobal("fetch", fetcher);
    return { platform, preferences, record, fetcher, registered };
  }
  const puts = (fetcher: ReturnType<typeof vi.fn>) => fetcher.mock.calls.filter(([path]) => path === "/api/mobile/push");

  it("registers APNs through the installed fetch once per connection and token", async () => {
    const { platform, fetcher } = await fixture();
    await Promise.all([registerPushForConnection(platform), registerPushForConnection(platform)]);
    await registerPushForConnection(platform);
    expect(puts(fetcher)).toHaveLength(1);
    expect(JSON.parse(puts(fetcher)[0][1].body)).toEqual({ service: "apns", token: "push-device-token", environment: "sandbox" });
    // connecting never shows the system's question; a sent message may
    expect(platform.registerPush).toHaveBeenCalledWith({ prompt: false });
    await registerPushForConnection(platform, { prompt: true });
    expect(platform.registerPush).toHaveBeenLastCalledWith({ prompt: true });
    platform.registerPush = vi.fn().mockResolvedValue({ platform: "fcm", token: "new-token" });
    await registerPushForConnection(platform);
    expect(JSON.parse(puts(fetcher)[1][1].body)).toEqual({ service: "fcm", token: "new-token" });
  });

  it("registers a phone paired over the computer's wi-fi, even one saved with push off", async () => {
    const { platform, fetcher, record } = await fixture();
    await createConnectionStore(platform).save({ ...record, transport: "companion", capabilities: { ...record.capabilities, notifications: false } }, "token");
    await registerPushForConnection(platform, { prompt: true });
    expect(platform.registerPush).toHaveBeenCalledWith({ prompt: true });
    expect(puts(fetcher)).toHaveLength(1);
  });

  it("asks when a turn-on tap lands while a quiet check is still running", async () => {
    const { platform } = await fixture();
    let release!: (value: null) => void;
    platform.registerPush = vi.fn().mockReturnValueOnce(new Promise((resolve) => { release = resolve; })).mockResolvedValue(null);
    const quiet = registerPushForConnection(platform);
    await vi.waitFor(() => expect(platform.registerPush).toHaveBeenCalledTimes(1));
    const asked = registerPushForConnection(platform, { prompt: true });
    release(null);
    await Promise.all([quiet, asked]);
    expect(platform.registerPush).toHaveBeenLastCalledWith({ prompt: true });
  });

  it("registers again when the workspace dropped the token", async () => {
    const { platform, fetcher, registered } = await fixture();
    await registerPushForConnection(platform);
    registered.push = null;
    await registerPushForConnection(platform);
    expect(puts(fetcher)).toHaveLength(2);
  });

  it("ignores failures, retries rejected registration and skips web", async () => {
    const { platform, fetcher, preferences, record } = await fixture();
    fetcher.mockRejectedValueOnce(new Error("offline"));
    await expect(registerPushForConnection(platform)).resolves.toBeUndefined();
    expect(preferences.has(`dusk.mobile.push.${record.id}`)).toBe(false);
    await registerPushForConnection(platform);
    expect(puts(fetcher)).toHaveLength(2);
    platform.native = false;
    await registerPushForConnection(platform);
    expect(puts(fetcher)).toHaveLength(2);
  });
});

describe("the app's own scanner reads every qr the desktop, the site or an older build draws", () => {
  const v2 = mobileLinkUrl({
    v: MOBILE_LINK_VERSION, workspace: { name: "Studio", environmentId: "env_1", kind: "mac" },
    grant: { id: "g1", secret: "s3cret", expiresAt: 1_900_000_000_000 },
    via: [{ kind: "https", url: "https://studio.example" }],
  });

  it("pairs from this computer's qr, an older desktop's https qr and the bare duskbot:// link alike", () => {
    for (const text of [pairingQrLink(v2), `https://dusk.bot/m/pair#${v2.split("?")[1]}&c=QWERTYPLKMNB`, `${v2}&c=QWERTYPLKMNB`, v2, ` ${v2} `]) {
      expect(readScanned(text), text).toMatchObject({ kind: "pair", payload: { v: 2, credential: "s3cret", grantId: "g1" } });
    }
  });

  it("pairs from an older server or companion qr", () => {
    expect(readScanned(`duskbot://pair?address=https%3A%2F%2Fworkspace.test&token=${credential}`)).toMatchObject({ kind: "pair", payload: { origin: "https://workspace.test" } });
    expect(readScanned(`https://dusk.bot/m/pair#address=https%3A%2F%2Fworkspace.test&token=${credential}`)).toMatchObject({ kind: "pair" });
  });

  it("opens the dusk cloud log in from a cloud's qr, with its email, the https link and duskbot:// alike", () => {
    expect(readScanned(universalSignInLink("owner@example.test"))).toEqual({ kind: "signin", email: "owner@example.test" });
    expect(readScanned("duskbot://signin?email=owner%40example.test")).toEqual({ kind: "signin", email: "owner@example.test" });
    expect(readScanned(universalSignInLink(null))).toEqual({ kind: "signin", email: "" });
  });

  it("a cloud qr with a code, or 8 typed letters, is a dusk cloud log in by code; 12 are nothing", () => {
    expect(readScanned(universalSignInLink("owner@example.test", "ABCD-EFGH"))).toEqual({ kind: "signin", email: "owner@example.test", code: "ABCDEFGH" });
    expect(readScanned("abcd-efgh")).toEqual({ kind: "account", code: "ABCDEFGH" });
    expect(readScanned(" ABCD EFGH ")).toEqual({ kind: "account", code: "ABCDEFGH" });
    expect(readScanned("ABCD-EFGH-JKLM")).toBeNull();
  });

  it("knows the store qr and refuses anything else", () => {
    expect(readScanned("https://apps.apple.com/app/id6834725640")).toEqual({ kind: "store" });
    expect(readScanned("https://dusk.bot/download")).toEqual({ kind: "store" });
    for (const text of ["https://dusk.bot/m/pair?m=x", "https://evil.example/m/pair#m=x", "https://dusk.bot/pricing", "hello", ""]) expect(readScanned(text), text).toBeNull();
  });
});

describe("a link attempt never spins forever", () => {
  it("one the computer never answers ends at the deadline with can't reach, for Try again", async () => {
    vi.useFakeTimers();
    try {
      vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>(() => {})));
      const attempt = redeemPairing(payload, fakePlatform().platform);
      const outcome = expect(attempt).rejects.toMatchObject({ name: "PairError", code: "unreachable" });
      await vi.advanceTimersByTimeAsync(LINK_DEADLINE_MS + 1);
      await outcome;
    } finally { vi.useRealTimers(); }
  });

  it("the guard passes a result or a failure that comes in time through as it is", async () => {
    await expect(linkDeadline(Promise.resolve("ok"), 50)).resolves.toBe("ok");
    await expect(linkDeadline(Promise.reject(new PairError("used")), 50)).rejects.toMatchObject({ code: "used" });
  });
});

describe("why a pairing failed", () => {
  const lan = { kind: "companion", url: "http://192.168.1.20:8810", net: "lan", priority: 0 } as const;

  it("tells a missing page API apart from a network failure", () => {
    expect(pairError(new TypeError("AbortSignal.any is not a function")).code).toBe("unsupported");
    expect(pairError(new TypeError("AbortSignal.any is not a function. (In 'AbortSignal.any([a, b])', 'AbortSignal.any' is undefined)")).code).toBe("unsupported");
    expect(pairError(new ReferenceError("structuredClone is not defined")).code).toBe("unsupported");
    for (const message of ["Failed to fetch", "Load failed", "NetworkError when attempting to fetch resource.", "offline"]) expect(pairError(new TypeError(message)).code).toBe("unreachable");
    expect(pairError(new DOMException("signal timed out", "TimeoutError")).code).toBe("unreachable");
    expect(pairError(new PairError("used")).code).toBe("used");
  });

  it("says the web view is too old, not that the computer is unreachable, when it lacks AbortSignal.any", async () => {
    vi.stubGlobal("fetch", vi.fn().mockImplementation(async () => response(v2Answer())));
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const native = AbortSignal.any;
    Reflect.deleteProperty(AbortSignal, "any");
    try {
      await expect(redeemPairing(pairingFromPayload(v2Payload()), fakePlatform().platform)).rejects.toMatchObject({ code: "unsupported" });
      installAbortSignalAny();
      await expect(redeemPairing(pairingFromPayload(v2Payload()), fakePlatform().platform)).resolves.toMatchObject({ token: "dusk_sess_test" });
    } finally { Object.defineProperty(AbortSignal, "any", { value: native, writable: true, configurable: true }); }
  });

  it("still says unreachable on a web page, whose companion route is never usable", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));
    const fake = fakePlatform();
    fake.platform.kind = "web";
    fake.platform.native = false;
    const source = pairingFromPayload({ ...v2Payload(), via: [lan, { kind: "https", url: "https://workspace.test" }] });
    await expect(redeemPairing(source, fake.platform)).rejects.toMatchObject({ code: "unreachable" });
    await expect(redeemPairing(pairingFromPayload({ ...v2Payload(), via: [lan] }), fake.platform)).rejects.toMatchObject({ code: "unsupported" });
  });
});
