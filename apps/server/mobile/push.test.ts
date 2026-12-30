import { generateKeyPairSync, verify } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { createPushSender, fcmMessage, READ_KIND, type PushMessage } from "./push.ts";

const rsa = generateKeyPairSync("rsa", { modulusLength: 2048 });
const message: PushMessage = {
  id: "message-1", kind: "reply", title: "body text", botId: "bot-1", botName: "Milo",
  threadId: "thread-1",
};
const data = { id: "message-1", kind: "reply", botId: "bot-1", threadId: "thread-1" };
let directory: string;
let fcmEnv: NodeJS.ProcessEnv;
const timestamp = 1_800_000_000_000;

it("carries the source place in the notification data", () => {
  const placed = { ...message, environmentId: "env-cloud" };
  expect(fcmMessage({ service: "fcm", token: "fixture-token", draws: true }, placed)).toMatchObject({ data: { environmentId: "env-cloud" } });
});

beforeAll(() => {
  directory = mkdtempSync(join(tmpdir(), "tako-push-"));
  const accountFile = join(directory, "account.json");
  writeFileSync(accountFile, JSON.stringify({
    project_id: "fixture-project", client_email: "push@fixture.example", token_uri: "https://oauth.example/token",
    private_key: rsa.privateKey.export({ format: "pem", type: "pkcs8" }).toString(),
  }));
  fcmEnv = { TAKO_FCM_SERVICE_ACCOUNT_FILE: accountFile, TAKO_FCM_HOST: "https://fcm.example" };
});
afterAll(() => { rmSync(directory, { recursive: true, force: true }); });

function checkJwt(value: string) {
  const [header, claims, signature] = value.split(".");
  expect(JSON.parse(Buffer.from(header, "base64url").toString()).alg).toBe("RS256");
  expect(verify("sha256", Buffer.from(`${header}.${claims}`), rsa.publicKey, Buffer.from(signature, "base64url"))).toBe(true);
  return JSON.parse(Buffer.from(claims, "base64url").toString());
}

describe("FCM push", () => {
  const target = { service: "fcm" as const, token: "fixture-registration" };
  let requests: Array<{ url: string; init: RequestInit }>;
  let status: number;
  let response: object;
  let clock: number;
  let tokenStatus: number;
  let fetch: typeof globalThis.fetch;

  beforeEach(() => {
    requests = [];
    status = 200;
    tokenStatus = 200;
    response = {};
    clock = timestamp;
    fetch = async (url, init) => {
      requests.push({ url: String(url), init: init! });
      return String(url) === "https://oauth.example/token"
        ? new Response(JSON.stringify({ access_token: "fixture-access", expires_in: 3600 }), { status: tokenStatus })
        : new Response(JSON.stringify(response), { status });
    };
  });
  function sender() { return createPushSender(fcmEnv, { fetch, now: () => clock }); }

  it("exchanges a signed assertion, caches the access token and sends metadata", async () => {
    const push = sender();
    expect(push.configured).toEqual(["fcm"]);
    expect(await push.send(target, message)).toBe("sent");
    expect(await push.send(target, message)).toBe("sent");
    expect(requests).toHaveLength(3);
    const exchange = requests[0];
    expect(exchange.url).toBe("https://oauth.example/token");
    expect(exchange.init.method).toBe("POST");
    expect(exchange.init.headers).toEqual({ "content-type": "application/x-www-form-urlencoded" });
    const form = new URLSearchParams(String(exchange.init.body));
    expect(form.get("grant_type")).toBe("urn:ietf:params:oauth:grant-type:jwt-bearer");
    expect(checkJwt(form.get("assertion")!)).toEqual({
      iss: "push@fixture.example", scope: "https://www.googleapis.com/auth/firebase.messaging",
      aud: "https://oauth.example/token", iat: timestamp / 1000, exp: timestamp / 1000 + 3600,
    });
    const sent = requests[1];
    expect(sent.url).toBe("https://fcm.example/v1/projects/fixture-project/messages:send");
    expect(sent.init.method).toBe("POST");
    expect(sent.init.headers).toEqual({ authorization: "Bearer fixture-access", "content-type": "application/json" });
    const body = String(sent.init.body);
    expect(body.includes("body text")).toBe(false);
    expect(JSON.parse(body)).toEqual({ message: {
      token: target.token, notification: { title: "Milo", body: "New message" }, data,
      android: { priority: "high", notification: { channel_id: "messages", tag: data.threadId } },
    } });
  });

  it("sends data only to an app that draws its own notifications, so Android wakes it while it is closed", async () => {
    const push = createPushSender(fcmEnv, { fetch, now: () => clock, log: () => {} });
    expect(await push.send({ ...target, draws: true }, { ...message, sealed: "s".repeat(90), badge: 2 })).toBe("sent");
    const sent = JSON.parse(String(requests.at(-1)!.init.body)).message;
    expect(sent).toEqual({
      token: target.token, android: { priority: "high", ttl: "2419200s" },
      data: { tako: "1", ...data, sealed: "s".repeat(90), botName: "Milo", badge: "2" },
    });
  });

  it("sends a conversation's read to an app that draws its own notifications at normal priority, as it shows nothing", async () => {
    const push = createPushSender(fcmEnv, { fetch, now: () => clock, log: () => {} });
    expect(await push.send({ ...target, draws: true }, { ...message, kind: READ_KIND })).toBe("sent");
    const sent = JSON.parse(String(requests.at(-1)!.init.body)).message;
    expect(sent.android).toEqual({ priority: "normal", ttl: "2419200s" });
    expect(sent.data).toMatchObject({ tako: "1", kind: "read", threadId: data.threadId });
  });

  it("refreshes five minutes before expiry", async () => {
    const push = sender();
    await push.send(target, message);
    clock += 55 * 60_000 - 1;
    await push.send(target, message);
    expect(requests.filter((request) => request.url.includes("oauth"))).toHaveLength(1);
    clock += 1;
    await push.send(target, message);
    expect(requests.filter((request) => request.url.includes("oauth"))).toHaveLength(2);
  });

  it("shares a token exchange between concurrent sends", async () => {
    const push = sender();
    expect(await Promise.all([push.send(target, message), push.send(target, message)])).toEqual(["sent", "sent"]);
    expect(requests.filter((request) => request.url.includes("oauth"))).toHaveLength(1);
  });

  it.each([
    [404, {}, "gone"],
    [400, { error: { status: "INVALID_ARGUMENT", message: "The registration token is invalid" } }, "gone"],
    [400, { error: { status: "INVALID_ARGUMENT", message: "Invalid notification field" } }, "failed"],
    [403, { error: { details: [{ errorCode: "UNREGISTERED" }] } }, "gone"],
    [500, { error: { status: "INTERNAL" } }, "failed"],
    [401, { error: { status: "UNAUTHENTICATED" } }, "failed"],
  ] as const)("maps status %s and error %j to %s", async (code, body, outcome) => {
    status = code;
    response = body;
    expect(await sender().send(target, message)).toBe(outcome);
  });

  it("fails a rejected token exchange and retries on the next send", async () => {
    tokenStatus = 500;
    const push = sender();
    expect(await push.send(target, message)).toBe("failed");
    expect(requests).toHaveLength(1);
    tokenStatus = 200;
    expect(await push.send(target, message)).toBe("sent");
  });

  it("returns failed on network errors", async () => {
    const push = createPushSender(fcmEnv, { fetch: async () => { throw new Error("offline"); } });
    expect(await push.send(target, message)).toBe("failed");
  });

  it("uses the default origin", async () => {
    const push = createPushSender({ TAKO_FCM_SERVICE_ACCOUNT_FILE: fcmEnv.TAKO_FCM_SERVICE_ACCOUNT_FILE }, { fetch });
    expect(await push.send(target, { ...message })).toBe("sent");
    expect(requests[1].url).toBe("https://fcm.googleapis.com/v1/projects/fixture-project/messages:send");
  });
});

describe("push configuration", () => {
  it("skips an unconfigured service and warns only on the first send", async () => {
    const log = vi.fn();
    const push = createPushSender({}, { log });
    expect(push.configured).toEqual([]);
    expect(log).not.toHaveBeenCalled();
    expect(await push.send({ service: "fcm", token: "fixture" }, message)).toBe("skipped");
    expect(await push.send({ service: "fcm", token: "fixture" }, message)).toBe("skipped");
    expect(log).toHaveBeenCalledExactlyOnceWith("mobile push: no FCM credentials on this server; phones get notifications only while the app is open");
  });

  it("logs a credential failure without error details", async () => {
    const log = vi.fn();
    const push = createPushSender(fcmEnv, { log, readFile: () => JSON.stringify({ private_key: "sensitive fixture details" }) });
    expect(push.configured).toEqual([]);
    expect(log.mock.calls).toEqual([["mobile push: could not load FCM credentials; FCM is disabled"]]);
  });
});
