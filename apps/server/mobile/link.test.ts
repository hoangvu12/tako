import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { parseMobileLink, type MobilePairingResponse, type MobileRedeemResponse } from "../../../packages/shared/mobile-link.ts";
import type { RequestAuth } from "../request-auth.ts";
import { SessionRegistry } from "../sessions.ts";
import { createDecipheriv, createPublicKey, diffieHellman, generateKeyPairSync, hkdfSync, type KeyObject } from "node:crypto";
import { PUSH_PREVIEW_SEAL } from "../../../packages/shared/phone-activity.ts";

import { BADGE_SYNC_MS, createMobileLink, DESKTOP_ACK_MS, phoneFrame, PUSH_GRACE_MS, pushPreview, type PhonePushLog, type ShownThread } from "./link.ts";
import { URGENT_HOLD_MS, type HeldPush } from "./desktop-holds.ts";
import { DESKTOP_PRESENCE_LEASE_MS } from "../../../packages/shared/notification.ts";
import { PRESENCE_OVERDUE_MS } from "./presence.ts";
import type { PushMessage, PushTarget } from "./push.ts";

const owner: RequestAuth = { kind: "loopback", scopes: ["admin", "client"] };
const service: RequestAuth = { kind: "loopback", scopes: ["client"], trust: "service" };
const fakeReq = (body: unknown, headers: Record<string, string> = {}) => ({ headers: { "content-type": "application/json", "x-forwarded-for": "203.0.113.9", ...headers }, socket: { remoteAddress: "127.0.0.1" }, body } as unknown as IncomingMessage & { body: unknown });

function fakeRes() {
  const out = { status: 0, body: undefined as unknown, headers: {} as Record<string, string>, closed: false };
  const res = { setHeader: (name: string, value: string) => { out.headers[name] = value; }, once: () => res, writableEnded: false, destroyed: false } as unknown as ServerResponse;
  return { res, out };
}
const json = (res: ServerResponse, status: number, body: unknown) => { const own = res as unknown as { _out?: { status: number; body: unknown } }; own._out = { status, body }; };
const readBody = async (req: IncomingMessage) => (req as IncomingMessage & { body: unknown }).body;

let dir: string, sessions: SessionRegistry, sent: Array<{ target: PushTarget; message: PushMessage }>;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "tako-mobile-"));
  sessions = new SessionRegistry({ file: join(dir, "sessions.json") });
  sent = [];
});
afterEach(() => { sessions.close(); rmSync(dir, { recursive: true, force: true }); });

function openPreview(key: KeyObject, sealed: string): string {
  const raw = Buffer.from(sealed, "base64url");
  const shared = diffieHellman({ privateKey: key, publicKey: createPublicKey({ key: { kty: "OKP", crv: "X25519", x: raw.subarray(0, 32).toString("base64url") }, format: "jwk" }) });
  const decipher = createDecipheriv("aes-256-gcm", Buffer.from(hkdfSync("sha256", shared, PUSH_PREVIEW_SEAL.salt, PUSH_PREVIEW_SEAL.info, 32)), raw.subarray(32, 44));
  decipher.setAuthTag(raw.subarray(raw.length - 16));
  return Buffer.concat([decipher.update(raw.subarray(44, raw.length - 16)), decipher.final()]).toString("utf8");
}

function link(extra: Partial<Parameters<typeof createMobileLink>[0]> = {}) {
  return createMobileLink({
    dataDir: dir, sessions,
    workspace: () => ({ name: "Test box", environmentId: "env-1", kind: "server" }),
    publicOrigin: () => "https://box.example.com",
    push: { configured: ["apns"], send: async (target, message) => { sent.push({ target, message }); return "sent"; } },
    log: () => {},
    ...extra,
  });
}

async function call(mobile: ReturnType<typeof link>, auth: RequestAuth, method: string, path: string, body: unknown = {}) {
  const { res } = fakeRes();
  const handled = await mobile.route({ req: fakeReq(body), res, path, method, auth, json, readBody });
  return { handled, ...(res as unknown as { _out: { status: number; body: any } })._out };
}
async function redeem(mobile: ReturnType<typeof link>, body: unknown) {
  const { res } = fakeRes();
  await mobile.publicRoute(fakeReq(body), res, "/api/mobile/redeem", "POST", json, readBody);
  return (res as unknown as { _out: { status: number; body: any } })._out;
}

describe("mobile link", () => {
  it("pairs a phone from a QR payload, lists it, and revoking ends its session", async () => {
    const mobile = link();
    const paired = await call(mobile, owner, "POST", "/api/mobile/pairing", { companion: [{ url: "http://192.168.1.4:8810", kind: "lan", priority: 30 }] });
    expect(paired.status).toBe(200);
    const answer = paired.body as MobilePairingResponse;
    const payload = parseMobileLink(answer.link)!;
    expect(payload.via.map((one) => one.kind)).toEqual(["https", "companion"]);
    expect(payload.workspace).toEqual({ name: "Test box", environmentId: "env-1", kind: "server" });

    const redeemed = await redeem(mobile, { secret: payload.grant.secret, attemptId: "attempt-0001", device: { name: "Sid's iPhone", platform: "ios" } });
    expect(redeemed.status).toBe(200);
    const phone = redeemed.body as MobileRedeemResponse;
    expect(phone.token).toMatch(/^tako_sess_/);
    expect(phone.scopes.sort()).toEqual(["admin", "client"]);
    expect(sessions.authenticate(phone.token)?.label).toBe("Sid's iPhone");
    // a lost answer is fetched again with the same attempt, never a second device
    expect((await redeem(mobile, { secret: payload.grant.secret, attemptId: "attempt-0001", device: { name: "x", platform: "ios" } })).body.token).toBe(phone.token);
    expect((await redeem(mobile, { secret: payload.grant.secret, attemptId: "attempt-0002", device: { name: "x", platform: "ios" } })).status).toBe(410);

    const listed = await call(mobile, owner, "GET", "/api/mobile/devices");
    expect(listed.body.devices).toHaveLength(1);
    expect(JSON.stringify(readFileSync(join(dir, "mobile-devices.json"), "utf8"))).not.toContain(phone.token);
    expect((await call(mobile, owner, "DELETE", `/api/mobile/devices/${phone.device.id}`)).status).toBe(200);
    expect(sessions.authenticate(phone.token)).toBeNull();
    expect((await call(mobile, owner, "GET", "/api/mobile/devices")).body.devices).toHaveLength(0);
  });

  it("tells a paired phone the ways to this workspace now, and nobody else", async () => {
    let origin = "https://box.example.com", endpoints: Array<{ url: string; kind: "lan" | "bonjour"; priority: number }> | null = [{ url: "http://192.168.1.4:8810", kind: "lan", priority: 30 }];
    const mobile = link({ publicOrigin: () => origin, companion: async () => endpoints });
    const payload = parseMobileLink((await call(mobile, owner, "POST", "/api/mobile/pairing")).body.link)!;
    const phone = (await redeem(mobile, { secret: payload.grant.secret, attemptId: "attempt-routes", device: { name: "p", platform: "ios" } })).body as MobileRedeemResponse;
    const auth: RequestAuth = { kind: "session", session: sessions.authenticate(phone.token)!, via: "bearer", scopes: phone.scopes };
    expect((await call(mobile, auth, "GET", "/api/mobile/routes")).body).toEqual({ https: [{ kind: "https", url: "https://box.example.com" }], companion: [{ kind: "companion", url: "http://192.168.1.4:8810", net: "lan", priority: 30 }] });
    origin = "https://new.example.com";
    endpoints = [{ url: "http://192.168.1.9:8810", kind: "lan", priority: 30 }, { url: "http://mac.local:8810", kind: "bonjour", priority: 300 }];
    const now = (await call(mobile, auth, "GET", "/api/mobile/routes")).body;
    expect(now.https).toEqual([{ kind: "https", url: "https://new.example.com" }]);
    expect(now.companion.map((one: { url: string }) => one.url)).toEqual(["http://192.168.1.9:8810", "http://mac.local:8810"]);
    endpoints = null;
    expect((await call(mobile, auth, "GET", "/api/mobile/routes")).body.companion).toBeNull();
    const client = sessions.issue({ label: "c", scopes: ["client"] });
    expect((await call(mobile, { kind: "session", session: sessions.authenticate(client.token)!, via: "bearer", scopes: ["client"] }, "GET", "/api/mobile/routes")).status).toBe(404);
  });

  it("only the owner or an admin pairs, and a service caller or client session cannot", async () => {
    const mobile = link();
    expect((await call(mobile, service, "POST", "/api/mobile/pairing")).status).toBe(403);
    const client = sessions.issue({ label: "c", scopes: ["client"] });
    const auth: RequestAuth = { kind: "session", session: sessions.authenticate(client.token)!, via: "bearer", scopes: ["client"] };
    expect((await call(mobile, auth, "POST", "/api/mobile/pairing")).status).toBe(403);
  });

  it("tells a phone a used or expired grant expired, so the app never says refused", async () => {
    const mobile = link();
    const answer = (await call(mobile, owner, "POST", "/api/mobile/pairing")).body as MobilePairingResponse;
    const wrong = await redeem(mobile, { secret: `${answer.payload.grant.secret.slice(0, -1)}x`, attemptId: "attempt-0101", device: { name: "p", platform: "ios" } });
    expect(wrong).toMatchObject({ status: 410, body: { code: "expired" } });
  });

  it("keeps a paired phone's session until the phone is removed, used or not", async () => {
    let clock = Date.now();
    sessions.close();
    sessions = new SessionRegistry({ file: join(dir, "sessions.json"), now: () => clock });
    const mobile = link();
    const answer = (await call(mobile, owner, "POST", "/api/mobile/pairing")).body as MobilePairingResponse;
    const phone = (await redeem(mobile, { secret: answer.payload.grant.secret, attemptId: "attempt-0402", device: { name: "p", platform: "ios" } })).body as MobileRedeemResponse;
    clock += 400 * 24 * 60 * 60_000;
    expect(sessions.authenticate(phone.token)).not.toBeNull();
    expect((await call(mobile, owner, "GET", "/api/mobile/devices")).body.devices).toHaveLength(1);
  });

  it("registers a phone for push and fans notifications out without their text", async () => {
    vi.useFakeTimers();
    const mobile = link();
    const answer = (await call(mobile, owner, "POST", "/api/mobile/pairing")).body as MobilePairingResponse;
    const phone = (await redeem(mobile, { secret: answer.payload.grant.secret, attemptId: "attempt-0004", device: { name: "p", platform: "ios" } })).body as MobileRedeemResponse;
    const auth: RequestAuth = { kind: "session", session: sessions.authenticate(phone.token)!, via: "bearer", scopes: phone.scopes };
    expect((await call(mobile, owner, "PUT", "/api/mobile/push", { service: "apns", token: "abcdef0123456789" })).status).toBe(403);
    expect((await call(mobile, auth, "PUT", "/api/mobile/push", { service: "apns", token: "abcdef0123456789", environment: "sandbox" })).body).toEqual({ ok: true, delivering: true, finished: true });
    await mobile.notify({ id: "n1", at: 1, read: false, kind: "mention", botId: "b1", botName: "Nova", threadId: "t1", title: "Nova", body: "secret text" });
    await vi.advanceTimersByTimeAsync(PUSH_GRACE_MS);
    expect(sent).toEqual([{ target: { service: "apns", token: "abcdef0123456789", environment: "sandbox" }, message: { id: "n1", kind: "mention", title: "Nova", botId: "b1", botName: "Nova", threadId: "t1", environmentId: "env-1" } }]);
    await mobile.notify({ id: "n1", at: 1, read: false, kind: "mention", botId: "b1", botName: "Nova", threadId: "t1", title: "Nova", body: "again" });
    await vi.advanceTimersByTimeAsync(PUSH_GRACE_MS);
    expect(sent).toHaveLength(1);
    vi.useRealTimers();
  });

  it("seals each push's preview to the phone's own key, counts the unread for the badge, and has Android draw it", async () => {
    vi.useFakeTimers();
    let unread = 3;
    const mobile = link({ unreadCount: () => unread });
    const answer = (await call(mobile, owner, "POST", "/api/mobile/pairing")).body as MobilePairingResponse;
    const phone = (await redeem(mobile, { secret: answer.payload.grant.secret, attemptId: "attempt-0201", device: { name: "p", platform: "android" } })).body as MobileRedeemResponse;
    const auth: RequestAuth = { kind: "session", session: sessions.authenticate(phone.token)!, via: "bearer", scopes: phone.scopes };
    const keys = generateKeyPairSync("x25519");
    const previewKey = keys.publicKey.export({ format: "jwk" }).x!;
    expect((await call(mobile, auth, "PUT", "/api/mobile/push", { service: "fcm", token: "fcm-token-0123456789", previewKey: Buffer.alloc(32).toString("base64url") })).status).toBe(400);
    expect((await call(mobile, auth, "PUT", "/api/mobile/push", { service: "fcm", token: "fcm-token-0123456789", previewKey, draws: true })).status).toBe(200);
    await mobile.notify({ id: "n7", at: 1, read: false, kind: "done", botId: "b1", botName: "Nova", threadId: "t1", title: "Nova finished", body: "The flights are booked for Friday" });
    await vi.advanceTimersByTimeAsync(PUSH_GRACE_MS);
    vi.useRealTimers();
    const [{ target, message }] = sent;
    expect(target).toEqual({ service: "fcm", token: "fcm-token-0123456789", draws: true });
    expect(message).toMatchObject({ id: "n7", botName: "Nova", threadId: "t1", environmentId: "env-1", badge: 3 });
    expect(JSON.stringify(message).includes("flights")).toBe(false);
    expect(openPreview(keys.privateKey, message.sealed!)).toBe("The flights are booked for Friday");
    unread = 0;
  });

  it("sends the test notification the way real ones go: drawn by the Android app, its text sealed to that phone, with the count", async () => {
    const mobile = link({ unreadCount: () => 3 });
    const answer = (await call(mobile, owner, "POST", "/api/mobile/pairing")).body as MobilePairingResponse;
    const phone = (await redeem(mobile, { secret: answer.payload.grant.secret, attemptId: "attempt-0211", device: { name: "p", platform: "android" } })).body as MobileRedeemResponse;
    const auth: RequestAuth = { kind: "session", session: sessions.authenticate(phone.token)!, via: "bearer", scopes: phone.scopes };
    const keys = generateKeyPairSync("x25519");
    await call(mobile, auth, "PUT", "/api/mobile/push", { service: "fcm", token: "fcm-token-0123456789", previewKey: keys.publicKey.export({ format: "jwk" }).x!, draws: true });
    expect((await call(mobile, auth, "POST", "/api/mobile/push/test")).body.results).toMatchObject([{ outcome: "sent" }]);
    const [{ target, message }] = sent;
    expect(target).toEqual({ service: "fcm", token: "fcm-token-0123456789", draws: true });
    expect(message.badge).toBe(3);
    expect(message.sealed && openPreview(keys.privateKey, message.sealed)).toBe("Test notification");
  });

  it("shows what a bot said, and for an ask what it is with its detail", () => {
    expect(pushPreview({ kind: "done", title: "Nova finished", body: "All  set\nfor Friday" })).toBe("All set for Friday");
    expect(pushPreview({ kind: "approval", title: "Nova needs your OK", body: "Send the invoice" })).toBe("Nova needs your OK: Send the invoice");
    expect(pushPreview({ kind: "done", title: "Nova", body: "x".repeat(300) })).toHaveLength(240);
  });

  it("a phone paired again with its install id replaces the pairing it made before, push or not", async () => {
    const mobile = link();
    const pairOnce = async (attemptId: string, install: string) => {
      const answer = (await call(mobile, owner, "POST", "/api/mobile/pairing")).body as MobilePairingResponse;
      return (await redeem(mobile, { secret: answer.payload.grant.secret, attemptId, device: { name: "p", platform: "android", install } })).body as MobileRedeemResponse;
    };
    const first = await pairOnce("attempt-0301", "0b5e6a52-6a0e-4f7e-9d0c-1f2e3d4c5b6a");
    const other = await pairOnce("attempt-0302", "9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d");
    const again = await pairOnce("attempt-0303", "0b5e6a52-6a0e-4f7e-9d0c-1f2e3d4c5b6a");
    const listed = (await call(mobile, owner, "GET", "/api/mobile/devices")).body.devices.map((one: { id: string }) => one.id);
    expect(listed).toEqual([other.device.id, again.device.id]);
    expect(sessions.authenticate(first.token)).toBeNull();
    expect(sessions.authenticate(other.token)).not.toBeNull();
    const odd = await pairOnce("attempt-0304", "not an id");
    expect((await call(mobile, owner, "GET", "/api/mobile/devices")).body.devices).toHaveLength(3);
    expect(sessions.authenticate(odd.token)).not.toBeNull();
  });

  it("a phone paired again takes its push token from the pairing it replaced, which is removed, so each notification arrives once", async () => {
    vi.useFakeTimers();
    const mobile = link();
    const pairOnce = async (attemptId: string) => {
      const answer = (await call(mobile, owner, "POST", "/api/mobile/pairing")).body as MobilePairingResponse;
      const phone = (await redeem(mobile, { secret: answer.payload.grant.secret, attemptId, device: { name: "p", platform: "ios" } })).body as MobileRedeemResponse;
      const auth: RequestAuth = { kind: "session", session: sessions.authenticate(phone.token)!, via: "bearer", scopes: phone.scopes };
      expect((await call(mobile, auth, "PUT", "/api/mobile/push", { service: "apns", token: "abcdef0123456789" })).status).toBe(200);
      return { phone, auth };
    };
    const first = await pairOnce("attempt-0201");
    const again = await pairOnce("attempt-0202");
    expect((await call(mobile, owner, "GET", "/api/mobile/devices")).body.devices.map((one: { id: string }) => one.id)).toEqual([again.phone.device.id]);
    expect(sessions.authenticate(first.phone.token)).toBeNull();
    await mobile.notify({ id: "n1", at: 1, read: false, kind: "mention", botId: "b1", botName: "Nova", threadId: "t1", title: "Nova", body: "x" });
    await vi.advanceTimersByTimeAsync(PUSH_GRACE_MS);
    expect(sent).toHaveLength(1);
    vi.useRealTimers();
  });

  it("registers an iPhone's Live Activity and push-to-start tokens, and an approval's ask id travels with its push", async () => {
    const mobile = link();
    const answer = (await call(mobile, owner, "POST", "/api/mobile/pairing")).body as MobilePairingResponse;
    const phone = (await redeem(mobile, { secret: answer.payload.grant.secret, attemptId: "attempt-0005", device: { name: "p", platform: "ios" } })).body as MobileRedeemResponse;
    const auth: RequestAuth = { kind: "session", session: sessions.authenticate(phone.token)!, via: "bearer", scopes: phone.scopes };
    expect((await call(mobile, owner, "PUT", "/api/mobile/activity", { threadId: "t1", token: "ab".repeat(16) })).status).toBe(403);
    expect((await call(mobile, auth, "PUT", "/api/mobile/activity", { threadId: "t1", token: "not hex" })).status).toBe(400);
    expect((await call(mobile, auth, "PUT", "/api/mobile/activity", { threadId: "t1", token: "ab".repeat(16) })).status).toBe(200);
    expect(mobile.activities("t1")).toHaveLength(1);
    expect((await call(mobile, auth, "DELETE", "/api/mobile/activity", { threadId: "t1" })).status).toBe(200);
    expect(mobile.activities("t1")).toHaveLength(0);
    expect((await call(mobile, auth, "PUT", "/api/mobile/activity-start", { token: "cd".repeat(16), environment: "sandbox" })).status).toBe(200);
    expect(mobile.state().devices[0]!.activityStart).toMatchObject({ token: "cd".repeat(16), environment: "sandbox" });
    await call(mobile, auth, "PUT", "/api/mobile/push", { service: "apns", token: "abcdef0123456789" });
    vi.useFakeTimers();
    await mobile.notify({ id: "n2", at: 1, read: false, kind: "approval", botId: "b1", botName: "Nova", threadId: "t1", title: "Nova", body: "x", requestId: "req-1" });
    await vi.advanceTimersByTimeAsync(PUSH_GRACE_MS);
    vi.useRealTimers();
    expect(sent.at(-1)?.message).toMatchObject({ kind: "approval", requestId: "req-1" });
  });

  it("asks an iPhone to start a Live Activity no more once its token for that is dead", async () => {
    const starts: string[] = [];
    const mobile = link({ push: { configured: ["apns"], send: async () => "sent", sendActivity: async (target) => { starts.push(target.token); return "gone"; } } });
    const answer = (await call(mobile, owner, "POST", "/api/mobile/pairing")).body as MobilePairingResponse;
    const phone = (await redeem(mobile, { secret: answer.payload.grant.secret, attemptId: "attempt-0006", device: { name: "p", platform: "ios" } })).body as MobileRedeemResponse;
    const auth: RequestAuth = { kind: "session", session: sessions.authenticate(phone.token)!, via: "bearer", scopes: phone.scopes };
    const ask = (requestId: string) => mobile.turnActivity("t1", { type: "ask", kind: "approve", requestId }, { attributes: { botId: "b1", botName: "Nova", threadId: "t1", color: "#fff", body: "tako" } });
    await call(mobile, auth, "PUT", "/api/mobile/activity-start", { token: "cd".repeat(16) });
    ask("req-1");
    await vi.waitFor(() => expect(mobile.state().devices[0]!.activityStart).toBeNull());
    ask("req-2");
    expect(starts).toEqual(["cd".repeat(16)]);
    await call(mobile, auth, "PUT", "/api/mobile/activity-start", { token: "ef".repeat(16) });
    ask("req-3");
    expect(starts).toEqual(["cd".repeat(16), "ef".repeat(16)]);
  });

  describe("away phones", () => {
    afterEach(() => { vi.useRealTimers(); });
    async function pushPhone(mobile: ReturnType<typeof link>, attempt: string) {
      const answer = (await call(mobile, owner, "POST", "/api/mobile/pairing")).body as MobilePairingResponse;
      const phone = (await redeem(mobile, { secret: answer.payload.grant.secret, attemptId: attempt, device: { name: "p", platform: "ios" } })).body as MobileRedeemResponse;
      const auth: RequestAuth = { kind: "session", session: sessions.authenticate(phone.token)!, via: "bearer", scopes: phone.scopes };
      await call(mobile, auth, "PUT", "/api/mobile/push", { service: "apns", token: "abcdef0123456789" });
      return auth;
    }
    const note = (id: string, threadId = "t1") => ({ id, at: 1, read: false, kind: "mention" as const, botId: "b1", botName: "Nova", threadId, title: "Nova", body: "x" });

    it("never pushes a conversation the open app is showing, and pushes the others after the grace", async () => {
      vi.useFakeTimers();
      const mobile = link();
      const auth = await pushPhone(mobile, "attempt-0101");
      expect((await call(mobile, auth, "PUT", "/api/mobile/presence", { away: false, threadId: "t1" })).status).toBe(200);
      await mobile.notify(note("n1"));
      await mobile.notify(note("n2", "t2"));
      await vi.advanceTimersByTimeAsync(PUSH_GRACE_MS - 1);
      expect(sent).toHaveLength(0);
      await vi.advanceTimersByTimeAsync(1);
      // the open app on another chat gets the push, so iOS shows its own banner
      expect(sent.map((one) => one.message.id)).toEqual(["n2"]);
    });

    it("drops a waiting push once the phone opens that conversation", async () => {
      vi.useFakeTimers();
      const mobile = link();
      const auth = await pushPhone(mobile, "attempt-0102");
      await call(mobile, auth, "PUT", "/api/mobile/presence", { away: false, threadId: null });
      await mobile.notify(note("n1"));
      await vi.advanceTimersByTimeAsync(1_000);
      await call(mobile, auth, "PUT", "/api/mobile/presence", { away: false, threadId: "t1" });
      await vi.advanceTimersByTimeAsync(PUSH_GRACE_MS);
      expect(sent).toHaveLength(0);
    });

    it("cancels a waiting push when the notification is read on any device", async () => {
      vi.useFakeTimers();
      const read = new Set<string>();
      const mobile = link({ isRead: (id) => read.has(id) });
      await pushPhone(mobile, "attempt-0103");
      await mobile.notify(note("n1"));
      await mobile.notify(note("n2", "t2"));
      await mobile.notify(note("n3", "t3"));
      mobile.read(["n1"]);
      // read somewhere without a frame reaching here: the push still checks before it leaves
      read.add("n2");
      await vi.advanceTimersByTimeAsync(PUSH_GRACE_MS);
      expect(sent.map((one) => one.message.id)).toEqual(["n3"]);
    });

    it("clears a conversation read anywhere on each Android phone that was shown it, even with its app closed", async () => {
      vi.useFakeTimers();
      const mobile = link({ unreadCount: () => 1, push: { configured: ["fcm"], send: async (target, message) => { sent.push({ target, message }); return "sent"; } } });
      const android = async (attempt: string, token: string) => {
        const answer = (await call(mobile, owner, "POST", "/api/mobile/pairing")).body as MobilePairingResponse;
        const phone = (await redeem(mobile, { secret: answer.payload.grant.secret, attemptId: attempt, device: { name: "p", platform: "android" } })).body as MobileRedeemResponse;
        const auth: RequestAuth = { kind: "session", session: sessions.authenticate(phone.token)!, via: "bearer", scopes: phone.scopes };
        await call(mobile, auth, "PUT", "/api/mobile/push", { service: "fcm", token, draws: true });
      };
      await android("attempt-0111", "fcm-token-phone-a");
      await android("attempt-0112", "fcm-token-phone-b");
      await mobile.notify(note("n1"));
      await vi.advanceTimersByTimeAsync(PUSH_GRACE_MS);
      await mobile.notify(note("n2"));
      await mobile.notify(note("n3", "t2"));
      await vi.advanceTimersByTimeAsync(PUSH_GRACE_MS);
      sent.length = 0;
      // part of a conversation read: its notification still has news
      mobile.read(["n1"]);
      expect(sent).toHaveLength(0);
      mobile.read(["n2"]);
      expect(sent.map((one) => [one.target.token, one.message.kind, one.message.threadId, one.message.id])).toEqual([
        ["fcm-token-phone-a", "read", "t1", "n2"], ["fcm-token-phone-b", "read", "t1", "n2"],
      ]);
      expect(sent[0].target.draws).toBe(true);
      expect(sent[0].message).toMatchObject({ botName: "Nova", badge: 1 });
      mobile.read(["n1", "n2"]);
      expect(sent).toHaveLength(2);
    });

    it("stops pushing to a phone whose service says its token is dead when it is told of a read", async () => {
      vi.useFakeTimers();
      const mobile = link({ push: { configured: ["apns"], send: async (target, message) => { sent.push({ target, message }); return message.kind === "read" ? "gone" : "sent"; } } });
      const auth = await pushPhone(mobile, "attempt-0114");
      await mobile.notify(note("n1"));
      await vi.advanceTimersByTimeAsync(PUSH_GRACE_MS);
      mobile.read(["n1"]);
      await vi.advanceTimersByTimeAsync(0);
      expect((await call(mobile, auth, "GET", "/api/mobile/device")).body.device.push).toBeNull();
      await mobile.notify(note("n2"));
      await vi.advanceTimersByTimeAsync(PUSH_GRACE_MS);
      expect(sent.map((one) => one.message.id)).toEqual(["n1", "n1"]);
    });

    it("tells each iPhone its new count once a read anywhere changes it, so its icon never keeps a number nothing is behind", async () => {
      vi.useFakeTimers();
      let unread = 2;
      const badges: Array<{ token: string; badge: number }> = [];
      const mobile = link({
        unreadCount: () => unread,
        push: {
          configured: ["apns"],
          send: async (target, message) => { sent.push({ target, message }); return "sent"; },
          sendBadge: async (target, badge) => { badges.push({ token: target.token, badge }); return "sent"; },
        },
      });
      await pushPhone(mobile, "attempt-0114");
      await mobile.notify(note("n1"));
      await vi.advanceTimersByTimeAsync(PUSH_GRACE_MS);
      expect(sent.map((one) => one.message.badge)).toEqual([2]);
      unread = 1;
      mobile.read(["n1"]);
      unread = 0;
      mobile.read(["n2"]);
      await vi.advanceTimersByTimeAsync(BADGE_SYNC_MS);
      expect(badges).toEqual([{ token: "abcdef0123456789", badge: 0 }]);
      mobile.read(["n3"]);
      await vi.advanceTimersByTimeAsync(BADGE_SYNC_MS);
      expect(badges).toHaveLength(1);
    });

    it("leaves finished bots out for a phone that asked for that, and still sends it questions, also after a restart", async () => {
      vi.useFakeTimers();
      const auth = await pushPhone(link(), "attempt-0115");
      const quiet = await call(link(), auth, "PUT", "/api/mobile/push", { service: "apns", token: "abcdef0123456789", finished: false });
      expect(quiet.body).toMatchObject({ finished: false });
      const mobile = link();
      const say = (id: string, kind: "done" | "question") => mobile.notify({ ...note(id), kind });
      await say("asked", "question");
      await say("finished", "done");
      await vi.advanceTimersByTimeAsync(PUSH_GRACE_MS);
      expect(sent.map((one) => one.message.id)).toEqual(["asked"]);
      await call(mobile, auth, "PUT", "/api/mobile/push", { service: "apns", token: "abcdef0123456789" });
      await say("finished-later", "done");
      await vi.advanceTimersByTimeAsync(PUSH_GRACE_MS);
      expect(sent.map((one) => one.message.id)).toEqual(["asked", "finished-later"]);
    });

    it("never sends a read to an Android phone whose notifications the system draws", async () => {
      vi.useFakeTimers();
      const mobile = link();
      const auth = await pushPhone(mobile, "attempt-0113");
      await call(mobile, auth, "PUT", "/api/mobile/push", { service: "fcm", token: "fcm-token-0123456789" });
      await mobile.notify(note("n1"));
      await vi.advanceTimersByTimeAsync(PUSH_GRACE_MS);
      mobile.read(["n1"]);
      expect(sent.map((one) => one.message.kind)).toEqual(["mention"]);
    });

    it("sends one push per conversation, the newest, when several land within the grace", async () => {
      vi.useFakeTimers();
      const mobile = link();
      await pushPhone(mobile, "attempt-0104");
      await mobile.notify(note("n1"));
      await mobile.notify(note("n2"));
      await vi.advanceTimersByTimeAsync(PUSH_GRACE_MS);
      expect(sent.map((one) => one.message.id)).toEqual(["n2"]);
    });

    it("counts an app that stopped checking in as away, even on the conversation it last showed", async () => {
      vi.useFakeTimers();
      const mobile = link();
      const auth = await pushPhone(mobile, "attempt-0105");
      await call(mobile, auth, "PUT", "/api/mobile/presence", { away: false, threadId: "t1" });
      await vi.advanceTimersByTimeAsync(64_000);
      await mobile.notify(note("n2"));
      await vi.advanceTimersByTimeAsync(PUSH_GRACE_MS);
      expect(sent.map((one) => one.message.id)).toEqual(["n2"]);
      await call(mobile, auth, "PUT", "/api/mobile/presence", { away: true, threadId: "t1" });
      await mobile.notify(note("n3"));
      await vi.advanceTimersByTimeAsync(PUSH_GRACE_MS);
      expect(sent.map((one) => one.message.id)).toEqual(["n2", "n3"]);
    });

    it("pushes what the open chat showed when the phone then goes quiet, as one suspended before its away got out", async () => {
      vi.useFakeTimers();
      const mobile = link();
      const auth = await pushPhone(mobile, "attempt-0106");
      await call(mobile, auth, "PUT", "/api/mobile/presence", { away: false, threadId: "t1" });
      await vi.advanceTimersByTimeAsync(10_000);
      await mobile.notify(note("n1"));
      await vi.advanceTimersByTimeAsync(PRESENCE_OVERDUE_MS - 10_000 - 1);
      expect(sent).toHaveLength(0);
      await vi.advanceTimersByTimeAsync(1);
      expect(sent.map((one) => one.message.id)).toEqual(["n1"]);
    });

    it("never pushes what the open chat showed once the phone checks in again", async () => {
      vi.useFakeTimers();
      const mobile = link();
      const auth = await pushPhone(mobile, "attempt-0107");
      await call(mobile, auth, "PUT", "/api/mobile/presence", { away: false, threadId: "t1" });
      await mobile.notify(note("n1"));
      await vi.advanceTimersByTimeAsync(20_000);
      await call(mobile, auth, "PUT", "/api/mobile/presence", { away: true, threadId: null });
      await vi.advanceTimersByTimeAsync(PRESENCE_OVERDUE_MS);
      expect(sent).toHaveLength(0);
    });

    it("pushes after the grace to a phone that never reported, and tries a failed push again at 10 s and 60 s", async () => {
      vi.useFakeTimers();
      const outcomes = ["failed", "failed", "sent"] as const;
      const tries: string[] = [];
      const mobile = link({ push: { configured: ["apns"], send: async (_target, message) => { tries.push(message.id); return outcomes[tries.length - 1] ?? "sent"; } } });
      await pushPhone(mobile, "attempt-0104");
      await mobile.notify(note("n1"));
      expect(tries).toEqual([]);
      await vi.advanceTimersByTimeAsync(PUSH_GRACE_MS);
      expect(tries).toEqual(["n1"]);
      await vi.advanceTimersByTimeAsync(10_000);
      expect(tries).toEqual(["n1", "n1"]);
      await vi.advanceTimersByTimeAsync(60_000);
      expect(tries).toEqual(["n1", "n1", "n1"]);
      await vi.advanceTimersByTimeAsync(120_000);
      expect(tries).toHaveLength(3);
    });

    it("never tries again a push the service refused, and keeps the phone's registration", async () => {
      vi.useFakeTimers();
      const tries: string[] = [];
      const mobile = link({ push: { configured: ["apns"], send: async (_target, message) => { tries.push(message.id); return "refused" as const; } } });
      await pushPhone(mobile, "attempt-0108");
      await mobile.notify(note("n1"));
      await vi.advanceTimersByTimeAsync(PUSH_GRACE_MS + 10_000 + 60_000 + 300_000);
      expect(tries).toEqual(["n1"]);
      await mobile.notify(note("n2", "t2"));
      await vi.advanceTimersByTimeAsync(PUSH_GRACE_MS);
      expect(tries).toEqual(["n1", "n2"]);
    });

    it("keeps trying a push the service could not take for five minutes", async () => {
      vi.useFakeTimers();
      const outcomes = ["failed", "failed", "failed", "sent"] as const;
      const tries: number[] = [];
      const mobile = link({ push: { configured: ["apns"], send: async () => { tries.push(Date.now()); return outcomes[tries.length - 1] ?? "sent"; } } });
      await pushPhone(mobile, "attempt-0106");
      await mobile.notify(note("n1"));
      await vi.advanceTimersByTimeAsync(PUSH_GRACE_MS + 10_000 + 60_000);
      expect(tries).toHaveLength(3);
      await vi.advanceTimersByTimeAsync(300_000);
      expect(tries).toHaveLength(4);
    });

    it("takes presence only from a paired phone", async () => {
      const mobile = link();
      const auth = await pushPhone(mobile, "attempt-0105");
      expect((await call(mobile, owner, "PUT", "/api/mobile/presence", { away: false })).status).toBe(403);
      expect((await call(mobile, auth, "PUT", "/api/mobile/presence", { away: "no" })).status).toBe(400);
      expect((await call(mobile, auth, "PUT", "/api/mobile/presence", { away: false, threadId: "no spaces" })).status).toBe(400);
      expect((await call(mobile, auth, "PUT", "/api/mobile/presence", { away: false, threadId: 7 })).status).toBe(400);
    });
  });

});

describe("a notification seen on one device", () => {
  afterEach(() => { vi.useRealTimers(); });
  const note = (id: string, threadId = "t1", kind: "mention" | "approval" = "mention") => ({ id, at: 1, read: false, kind, botId: "b1", botName: "Nova", threadId, title: "Nova", body: "x", ...(kind === "approval" ? { requestId: "req-1" } : {}) });
  async function phone(mobile: ReturnType<typeof link>, attempt: string, push: Record<string, unknown> | null = { service: "apns", token: `${attempt}-0123456789`, environment: "sandbox" }, pairing?: { scopes: string[] }) {
    const answer = (await call(mobile, owner, "POST", "/api/mobile/pairing", pairing)).body as MobilePairingResponse;
    const redeemed = (await redeem(mobile, { secret: answer.payload.grant.secret, attemptId: attempt, device: { name: "p", platform: "ios" } })).body as MobileRedeemResponse;
    const auth: RequestAuth = { kind: "session", session: sessions.authenticate(redeemed.token)!, via: "bearer", scopes: redeemed.scopes };
    if (push) await call(mobile, auth, "PUT", "/api/mobile/push", push);
    return auth;
  }
  const desk = async (mobile: ReturnType<typeof link>, here: boolean, shown?: string[], client = "desk-client-1", as: RequestAuth = owner) =>
    (await call(mobile, as, "PUT", "/api/mobile/desktop", { client, here, ...(shown ? { shown } : {}) })) as { status: number; body: { person?: string } };
  const read = new Set<string>();
  beforeEach(() => { read.clear(); });
  const withReads = (extra: Partial<Parameters<typeof link>[0]> = {}) => link({ isRead: (id) => read.has(id), ...extra });

  it("holds the phone's push while the person is at the desktop that showed it, and sends it once they leave with it unread", async () => {
    vi.useFakeTimers();
    const mobile = withReads();
    await phone(mobile, "attempt-0201");
    await desk(mobile, true);
    await mobile.notify(note("n1"));
    expect((await desk(mobile, true, ["n1"])).status).toBe(200);
    await vi.advanceTimersByTimeAsync(PUSH_GRACE_MS * 10);
    expect(sent).toHaveLength(0);
    await desk(mobile, false);
    await vi.advanceTimersByTimeAsync(0);
    expect(sent.map((one) => one.message.id)).toEqual(["n1"]);
  });

  it("sends a held push when the desktop goes quiet past its lease (a closed lid, a quit app)", async () => {
    vi.useFakeTimers();
    const mobile = withReads();
    await phone(mobile, "attempt-0202");
    await desk(mobile, true, []);
    await mobile.notify(note("n1"));
    await desk(mobile, true, ["n1"]);
    await vi.advanceTimersByTimeAsync(DESKTOP_PRESENCE_LEASE_MS - 100);
    expect(sent).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(200);
    expect(sent.map((one) => one.message.id)).toEqual(["n1"]);
  });

  it("sends what needs the person (an approval) after the ceiling even while they stay at the desktop, and holds a done for as long as they do", async () => {
    vi.useFakeTimers();
    const mobile = withReads();
    await phone(mobile, "attempt-0210");
    await desk(mobile, true);
    await mobile.notify(note("ask", "t1", "approval"));
    await mobile.notify(note("done", "t2"));
    await desk(mobile, true, ["ask", "done"]);
    for (let at = 0; at < URGENT_HOLD_MS - 20_000; at += 20_000) { await vi.advanceTimersByTimeAsync(20_000); await desk(mobile, true); }
    expect(sent).toHaveLength(0);
    for (let at = 0; at < 60_000; at += 20_000) { await vi.advanceTimersByTimeAsync(20_000); await desk(mobile, true); }
    expect(sent.map((one) => [one.message.id, one.message.requestId])).toEqual([["ask", "req-1"]]);
  });

  it("never sends a held push that was read while it waited, nor a read for it", async () => {
    vi.useFakeTimers();
    const mobile = withReads();
    await phone(mobile, "attempt-0203");
    await desk(mobile, true);
    await mobile.notify(note("n1"));
    await desk(mobile, true, ["n1"]);
    await vi.advanceTimersByTimeAsync(PUSH_GRACE_MS);
    read.add("n1");
    mobile.read(["n1"]);
    await desk(mobile, false);
    await vi.advanceTimersByTimeAsync(DESKTOP_PRESENCE_LEASE_MS * 2);
    expect(sent).toHaveLength(0);
  });

  it("pushes as before when the desktop showed it to nobody, or said so only after the grace", async () => {
    vi.useFakeTimers();
    const mobile = withReads();
    await phone(mobile, "attempt-0204");
    await mobile.notify(note("n1"));
    await desk(mobile, false, ["n1"]);
    await mobile.notify(note("n2", "t2"));
    await vi.advanceTimersByTimeAsync(PUSH_GRACE_MS);
    await desk(mobile, true, ["n2"]);
    expect(sent.map((one) => one.message.id).sort()).toEqual(["n1", "n2"]);
  });

  it("never pushes a notification read before its grace ends, whichever arrived first", async () => {
    vi.useFakeTimers();
    const mobile = withReads();
    await phone(mobile, "attempt-0205");
    read.add("n1");
    mobile.read(["n1"]);
    await mobile.notify(note("n1"));
    await vi.advanceTimersByTimeAsync(PUSH_GRACE_MS * 2);
    expect(sent).toHaveLength(0);
  });

  it("gives the desktop's held banner time to say it showed it before a phone open elsewhere is pushed", async () => {
    vi.useFakeTimers();
    const mobile = withReads();
    const auth = await phone(mobile, "attempt-0206");
    await call(mobile, auth, "PUT", "/api/mobile/presence", { away: false, threadId: "t9" });
    const token = (await desk(mobile, true)).body.person!;
    expect(phoneFrame({ threadId: "t1" })).toEqual({ phones: { [token]: "open" } });
    expect(phoneFrame({ threadId: "t9" })).toEqual({ phones: { [token]: "viewing" } });
    await mobile.notify(note("n1"));
    await vi.advanceTimersByTimeAsync(PUSH_GRACE_MS + 100);
    await desk(mobile, true, ["n1"]);
    await vi.advanceTimersByTimeAsync(DESKTOP_ACK_MS);
    expect(sent).toHaveLength(0);
    await call(mobile, auth, "PUT", "/api/mobile/presence", { away: true });
    expect(phoneFrame({ threadId: "t1" })).toEqual({});
  });

  it("never lets a phone that cannot be pushed, or went quiet while open on a chat, quiet the desktop; that phone still gets the push", async () => {
    vi.useFakeTimers();
    const mobile = withReads();
    const silent = await phone(mobile, "attempt-0211", null);
    await call(mobile, silent, "PUT", "/api/mobile/presence", { away: false, threadId: "t1" });
    expect(phoneFrame({ threadId: "t1" })).toEqual({});
    const auth = await phone(mobile, "attempt-0212");
    await call(mobile, auth, "PUT", "/api/mobile/presence", { away: false, threadId: "t1" });
    expect(Object.values(phoneFrame({ threadId: "t1" }).phones ?? {})).toEqual(["viewing"]);
    await mobile.notify(note("n1"));
    await vi.advanceTimersByTimeAsync(PRESENCE_OVERDUE_MS);
    expect(phoneFrame({ threadId: "t1" })).toEqual({});
    expect(sent.map((one) => one.message.id)).toEqual(["n1"]);
  });

  it("never lets the owner's desktop hold a chat-only phone's push, nor that phone quiet the owner's desktop", async () => {
    vi.useFakeTimers();
    const mobile = withReads();
    const full = await phone(mobile, "attempt-0213");
    const chatOnly = await phone(mobile, "attempt-0214", undefined, { scopes: ["client"] });
    const ownerToken = (await desk(mobile, true)).body.person!;
    await call(mobile, chatOnly, "PUT", "/api/mobile/presence", { away: false, threadId: "t1" });
    const quieted = Object.keys(phoneFrame({ threadId: "t1" }).phones ?? {});
    expect(quieted).toHaveLength(1);
    expect(quieted).not.toContain(ownerToken);
    await call(mobile, chatOnly, "PUT", "/api/mobile/presence", { away: true });
    await mobile.notify(note("n1"));
    await desk(mobile, true, ["n1"]);
    await vi.advanceTimersByTimeAsync(PUSH_GRACE_MS);
    expect(sent.map((one) => one.target.token)).toEqual(["attempt-0214-0123456789"]);
    expect((await call(mobile, full, "PUT", "/api/mobile/desktop", { client: "desk-client-1", here: true })).status).toBe(403);
  });

  it("only a person's desktop may say where they are", async () => {
    const mobile = withReads();
    const auth = await phone(mobile, "attempt-0207");
    expect((await call(mobile, auth, "PUT", "/api/mobile/desktop", { client: "desk-client-1", here: true })).status).toBe(403);
    expect((await call(mobile, service, "PUT", "/api/mobile/desktop", { client: "desk-client-1", here: true })).status).toBe(403);
    expect((await call(mobile, owner, "PUT", "/api/mobile/desktop", { client: "x", here: true })).status).toBe(400);
    expect((await call(mobile, owner, "PUT", "/api/mobile/desktop", { client: "desk-client-1", here: "yes" })).status).toBe(400);
    expect((await call(mobile, owner, "PUT", "/api/mobile/desktop", { client: "desk-client-1", here: true, shown: ["bad id!"] })).status).toBe(400);
  });

  it("sends an iPhone a read naming every notification of the conversation it was shown, with no count in it", async () => {
    vi.useFakeTimers();
    const mobile = withReads();
    await phone(mobile, "attempt-0208");
    await mobile.notify(note("n1"));
    await vi.advanceTimersByTimeAsync(PUSH_GRACE_MS);
    await mobile.notify(note("n2"));
    await vi.advanceTimersByTimeAsync(PUSH_GRACE_MS);
    mobile.read(["n1", "n2"]);
    await vi.advanceTimersByTimeAsync(0);
    const last = sent.at(-1)!;
    expect([last.message.kind, last.message.id, last.message.ids, last.message.badge, last.target.environment]).toEqual(["read", "n2", ["n1", "n2"], undefined, "sandbox"]);
  });

  it("after a restart, a read still takes away what phones were shown, and a held push keeps its ask and waits for the desktop that showed it", async () => {
    vi.useFakeTimers();
    const shown = new Map<string, ShownThread & { deviceId: string; threadId: string }>();
    const held = new Map<string, HeldPush & { deviceId: string }>();
    const forgotten: string[] = [];
    const pushLog: PhonePushLog = {
      load: () => ({ shown: [...shown.values()], held: [...held.values()] }),
      setShown: (deviceId, threadId, thread) => { if (thread) shown.set(`${deviceId}/${threadId}`, { deviceId, threadId, ...thread }); else shown.delete(`${deviceId}/${threadId}`); },
      setHeld: (deviceId, notificationId, push) => { if (push) held.set(`${deviceId}/${notificationId}`, { deviceId, ...push }); else held.delete(`${deviceId}/${notificationId}`); },
      forgetDevice: (deviceId) => { forgotten.push(deviceId); },
    };
    const first = withReads({ pushLog });
    await phone(first, "attempt-0209");
    await first.notify(note("n1"));
    await vi.advanceTimersByTimeAsync(PUSH_GRACE_MS);
    await desk(first, true, [], "desk-a-000001");
    await desk(first, true, [], "desk-b-000001");
    await first.notify(note("n2", "t2"));
    await first.notify(note("n3", "t3", "approval"));
    await desk(first, true, ["n2"], "desk-a-000001");
    await desk(first, true, ["n3"], "desk-b-000001");
    await vi.advanceTimersByTimeAsync(PUSH_GRACE_MS);
    expect(sent.map((one) => one.message.id)).toEqual(["n1"]);
    expect([...held.values()].map((one) => one.message.id).sort()).toEqual(["n2", "n3"]);

    const after: PushMessage[] = [];
    const second = withReads({ pushLog, push: { configured: ["apns"], send: async (_target, message) => { after.push(message); return "sent"; } } });
    second.read(["n1"]);
    await vi.advanceTimersByTimeAsync(0);
    expect(after.map((one) => [one.kind, one.id])).toEqual([["read", "n1"]]);
    await desk(second, true, [], "desk-a-000001");
    await vi.advanceTimersByTimeAsync(DESKTOP_PRESENCE_LEASE_MS / 2);
    await desk(second, true, [], "desk-a-000001");
    await vi.advanceTimersByTimeAsync(DESKTOP_PRESENCE_LEASE_MS / 2);
    expect(after.map((one) => one.id)).toEqual(["n1", "n3"]);
    expect(after[1]).toMatchObject({ kind: "approval", requestId: "req-1" });
    await desk(second, false, [], "desk-a-000001");
    await vi.advanceTimersByTimeAsync(0);
    expect(after.map((one) => one.id)).toEqual(["n1", "n3", "n2"]);
    expect(held.size).toBe(0);

    const device = second.state().devices[0]!;
    sessions.revoke(device.sessionId);
    expect(forgotten).toContain(device.id);
  });
});
