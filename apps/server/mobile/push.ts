import { createHash, createPrivateKey, sign, type KeyObject } from "node:crypto";
import { readFileSync } from "node:fs";
import { connect, constants, type ClientHttp2Session } from "node:http2";
import type { PushService } from "../../../packages/shared/mobile-link.ts";
import { pushCategory, TURN_ACTIVITY_TYPE, type TurnActivityAttributes, type TurnActivityState } from "../../../packages/shared/phone-activity.ts";

/** What a push carries: never a message body in the clear. The preview line goes sealed to the phone's own key, so only
 * that phone shows what was said; Apple and Google see who wrote. */
export interface PushMessage {
  id: string;
  kind: string;
  title: string;
  botId: string;
  botName: string;
  threadId: string;
  environmentId?: string;
  /** an approval's or question's ask, so the notification's buttons answer that one */
  requestId?: string;
  /** the preview line sealed to the phone's push key (PUSH_PREVIEW_SEAL) */
  sealed?: string;
  /** the app icon's count: unread notifications */
  badge?: number;
  /** a read: every notification of the conversation it takes away, `id` the newest */
  ids?: string[];
}

/** One Live Activity push: an update, the end, or (push-to-start) the start of one. Never carries `line`. */
export interface ActivityPush {
  event: "update" | "end" | "start";
  state: Omit<TurnActivityState, "line">;
  /** epoch seconds; the phone drops a push older than the one it showed */
  timestamp: number;
  /** end only: when the lock screen lets it go, epoch seconds */
  dismissAt?: number;
  /** start only */
  attributes?: TurnActivityAttributes;
  /** 10 for what the person must see now (an ask, the end), 5 for a step */
  priority: 5 | 10;
}

export interface PushTarget {
  service: PushService;
  token: string;
  environment?: "sandbox" | "production";
  /** FCM: the app draws the notification itself, so the push is data-only and wakes it while it is closed */
  draws?: boolean;
}

/** `gone`: the service says the token is dead, so the phone's registration is dropped. `refused`: the service turned the
 * push down for a reason sending it again will not fix, so it is not retried; the registration is kept. */
export type PushOutcome = "sent" | "gone" | "failed" | "refused" | "skipped";

export interface PushSender {
  configured: readonly PushService[];
  send(target: PushTarget, message: PushMessage): Promise<PushOutcome>;
  /** APNs only: the app icon's count and nothing else, no alert and no sound */
  sendBadge?(target: PushTarget, badge: number): Promise<PushOutcome>;
  /** APNs only; `target.token` is the activity's own token, or the push-to-start one */
  sendActivity?(target: PushTarget, push: ActivityPush): Promise<PushOutcome>;
}

/** The APNs body of a Live Activity push. */
export function activityApnsBody(push: ActivityPush): object {
  return {
    aps: {
      timestamp: push.timestamp, event: push.event, "content-state": push.state,
      ...(push.event === "end" && push.dismissAt ? { "dismissal-date": push.dismissAt } : {}),
      ...(push.event === "start" && push.attributes ? {
        "attributes-type": TURN_ACTIVITY_TYPE, attributes: push.attributes,
        alert: { title: push.attributes.botName, body: "Waiting for you" },
      } : {}),
    },
  };
}

/** One APNs or FCM request; a dead connection is dropped and the push tried once more on a new one. */
export const SERVICE_TIMEOUT_MS = 6_000;

function jwt(header: object, claims: object, key: KeyObject): string {
  const input = [header, claims].map((part) => Buffer.from(JSON.stringify(part)).toString("base64url")).join(".");
  const signature = sign("sha256", Buffer.from(input), { key, dsaEncoding: "ieee-p1363" });
  return `${input}.${signature.toString("base64url")}`;
}

function messageData(message: PushMessage): Record<string, string> {
  return {
    kind: message.kind, botId: message.botId, threadId: message.threadId, id: message.id,
    ...(message.environmentId !== undefined ? { environmentId: message.environmentId } : {}),
    ...(message.requestId !== undefined ? { requestId: message.requestId } : {}),
    ...(message.sealed !== undefined ? { sealed: message.sealed } : {}),
    ...(message.ids?.length ? { ids: message.ids.join(",") } : {}),
  };
}

const iconCount = (badge: number | undefined) => badge !== undefined && Number.isSafeInteger(badge) && badge >= 0 ? Math.min(badge, 9999) : undefined;
const badgeOf = (message: PushMessage) => iconCount(message.badge);

export const TEST_KIND = "test";
const clearLine = (message: PushMessage) => message.kind === TEST_KIND ? message.title : "New message";

/** Each push stacks under its conversation (`thread-id`); the app's extension opens the sealed preview (`mutable-content`). */
export function apnsAlertBody(message: PushMessage): object {
  const category = pushCategory(message);
  const badge = badgeOf(message);
  return {
    aps: {
      alert: { title: message.botName, body: clearLine(message) }, sound: "default", "thread-id": message.threadId, "mutable-content": 1,
      ...(badge !== undefined ? { badge } : {}), ...(category ? { category } : {}),
    },
    tako: messageData(message),
  };
}

/** This conversation was read, up to `id`: a data-only push to an Android app that draws its own notifications, and a
 * background push to an iPhone, whose app takes the conversation's notifications away. */
export const READ_KIND = "read";

/** Apple wakes the app for it in the background (content-available), shows nothing, and may hold or drop it: an iPhone
 * also clears what was read each time the app runs. */
export function apnsReadBody(message: PushMessage): object {
  return { aps: { "content-available": 1 }, tako: messageData(message) };
}

/** APNs makes it the notification's identifier: a retried push replaces itself, and a read takes away exactly the ones it
 * names (the app matches this or the message's own id). APNs takes 64 bytes, so a longer id goes hashed. */
export function apnsCollapseId(id: string): string {
  return id.length <= 64 ? id : createHash("sha256").update(id).digest("hex");
}

export const badgeApnsBody = (badge: number): object => ({ aps: { badge } });

/** The FCM message. An app that draws its own gets data only, which Android hands it even while it is closed; an older
 * app gets the system-drawn notification. */
export function fcmMessage(target: PushTarget, message: PushMessage): object {
  if (target.draws) {
    const badge = badgeOf(message);
    return {
      token: target.token,
      data: { tako: "1", ...messageData(message), botName: message.botName, ...(badge !== undefined ? { badge: String(badge) } : {}) },
      // FCM deprioritizes an app whose high priority messages show nothing, and a read only takes a notification away
      android: { priority: message.kind === READ_KIND ? "normal" : "high", ttl: "2419200s" },
    };
  }
  return {
    token: target.token, notification: { title: message.botName, body: clearLine(message) }, data: messageData(message),
    android: { priority: "high", notification: { channel_id: "messages", tag: message.threadId } },
  };
}

export function createPushSender(env: NodeJS.ProcessEnv = process.env, deps: {
  http2Connect?: typeof connect;
  fetch?: typeof globalThis.fetch;
  now?: () => number;
  readFile?: (path: string) => string | Buffer;
  log?: (message: string) => void;
  /** SERVICE_TIMEOUT_MS */
  serviceTimeoutMs?: number;
} = {}): PushSender {
  const serviceTimeoutMs = deps.serviceTimeoutMs ?? SERVICE_TIMEOUT_MS;
  const readFile = deps.readFile ?? readFileSync;
  const now = deps.now ?? Date.now;
  const log = deps.log ?? console.warn;
  const http2Connect = deps.http2Connect ?? connect;
  const fetch = deps.fetch ?? globalThis.fetch;
  const configured: PushService[] = [];
  let apns: { key: KeyObject; keyId: string; teamId: string; topic: string } | undefined;
  let fcm: { key: KeyObject; projectId: string; email: string; tokenUri: string } | undefined;

  const { TAKO_APNS_KEY_FILE: keyFile, TAKO_APNS_KEY_ID: keyId, TAKO_APNS_TEAM_ID: teamId, TAKO_APNS_TOPIC: topic } = env;
  if (keyFile || keyId || teamId || topic) {
    try {
      if (!keyFile || !keyId || !teamId || !topic) throw new Error("incomplete credentials");
      const key = createPrivateKey(readFile(keyFile));
      if (key.asymmetricKeyType !== "ec" || key.asymmetricKeyDetails?.namedCurve !== "prime256v1") throw new Error("invalid key");
      apns = { key, keyId, teamId, topic };
      configured.push("apns");
    } catch {
      log("mobile push: could not load APNs credentials; APNs is disabled");
    }
  }
  if (env.TAKO_FCM_SERVICE_ACCOUNT_FILE) {
    try {
      const account = JSON.parse(readFile(env.TAKO_FCM_SERVICE_ACCOUNT_FILE).toString());
      if (![account.project_id, account.client_email, account.private_key, account.token_uri].every((value) => typeof value === "string" && value.length > 0)) throw new Error("invalid account");
      const key = createPrivateKey(account.private_key);
      if (key.asymmetricKeyType !== "rsa") throw new Error("invalid key");
      fcm = { key, projectId: account.project_id, email: account.client_email, tokenUri: account.token_uri };
      configured.push("fcm");
    } catch {
      log("mobile push: could not load FCM credentials; FCM is disabled");
    }
  }

  let providerToken: { value: string; createdAt: number } | undefined;
  let session: ClientHttp2Session | undefined;
  let sessionOrigin: string | undefined;
  function apnsSession(origin: string): ClientHttp2Session {
    if (session && sessionOrigin === origin && !session.closed && !session.destroyed) return session;
    session?.close();
    const current = http2Connect(origin);
    session = current;
    sessionOrigin = origin;
    const discard = () => { if (session === current) session = undefined; };
    current.on("error", () => { discard(); current.destroy(); });
    current.on("close", discard);
    current.on("goaway", () => { discard(); current.close(); });
    current.unref();
    return current;
  }

  async function sendApns(target: PushTarget, kind: { type: "alert"; priority?: 5; collapse?: string } | { type: "background" } | { type: "liveactivity"; priority: 5 | 10 }, payload: object, again = true): Promise<PushOutcome> {
    const credentials = apns!;
    const timestamp = now();
    if (!providerToken || timestamp - providerToken.createdAt >= 50 * 60_000) {
      providerToken = {
        value: jwt({ alg: "ES256", kid: credentials.keyId }, { iss: credentials.teamId, iat: Math.floor(timestamp / 1000) }, credentials.key),
        createdAt: timestamp,
      };
    }
    const origin = env.TAKO_APNS_HOST ?? (target.environment === "sandbox" ? "https://api.sandbox.push.apple.com" : "https://api.push.apple.com");
    const current = apnsSession(origin);
    return new Promise<PushOutcome>((resolve) => {
      const request = current.request({
        ":method": "POST", ":path": `/3/device/${target.token}`,
        authorization: `bearer ${providerToken!.value}`,
        ...(kind.type === "alert"
          ? { "apns-topic": credentials.topic, "apns-push-type": "alert", "apns-priority": String(kind.priority ?? 10), ...(kind.collapse ? { "apns-collapse-id": kind.collapse } : {}) }
          : kind.type === "background"
            ? { "apns-topic": credentials.topic, "apns-push-type": "background", "apns-priority": "5" }
            : { "apns-topic": `${credentials.topic}.push-type.liveactivity`, "apns-push-type": "liveactivity", "apns-priority": String(kind.priority) }),
      });
      let status = 0;
      let body = "";
      let settled = false;
      const finish = (outcome: PushOutcome) => { if (settled) return; settled = true; clearTimeout(timer); resolve(outcome); };
      // a connection that went quiet (a NAT or APNs dropped it) answers nothing; it is dropped so the next push opens a new one
      const timer = setTimeout(() => {
        request.close(constants.NGHTTP2_CANCEL);
        if (session === current) session = undefined;
        current.destroy();
        if (again) { settled = true; resolve(sendApns(target, kind, payload, false)); } else finish("failed");
      }, serviceTimeoutMs);
      request.setEncoding("utf8");
      request.on("response", (headers) => { status = Number(headers[":status"]); });
      request.on("data", (chunk: string) => { body += chunk; });
      request.on("error", () => finish("failed"));
      request.on("close", () => finish("failed"));
      request.on("end", () => {
        if (status === 200) return finish("sent");
        if (status === 410) return finish("gone");
        let reason: unknown;
        try { reason = JSON.parse(body).reason; } catch {}
        finish(status === 400 && (reason === "BadDeviceToken" || reason === "DeviceTokenNotForTopic") ? "gone" : "failed");
      });
      request.end(JSON.stringify(payload));
    });
  }

  let accessToken: { value: string; expiresAt: number } | undefined;
  let tokenExchange: Promise<string> | undefined;
  async function fcmToken(): Promise<string> {
    if (accessToken && now() < accessToken.expiresAt - 5 * 60_000) return accessToken.value;
    if (tokenExchange) return tokenExchange;
    const credentials = fcm!;
    tokenExchange = (async () => {
      const timestamp = now();
      const iat = Math.floor(timestamp / 1000);
      const assertion = jwt({ alg: "RS256", typ: "JWT" }, {
        iss: credentials.email, scope: "https://www.googleapis.com/auth/firebase.messaging",
        aud: credentials.tokenUri, iat, exp: iat + 3600,
      }, credentials.key);
      const response = await fetch(credentials.tokenUri, {
        method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }),
        signal: AbortSignal.timeout(serviceTimeoutMs),
      });
      if (!response.ok) throw new Error("token exchange failed");
      const token = await response.json() as { access_token?: unknown; expires_in?: unknown } | null;
      if (!token || typeof token.access_token !== "string" || !token.access_token || typeof token.expires_in !== "number" || !Number.isFinite(token.expires_in) || token.expires_in <= 0) throw new Error("invalid token response");
      accessToken = { value: token.access_token, expiresAt: timestamp + token.expires_in * 1000 };
      return accessToken.value;
    })();
    try { return await tokenExchange; } finally { tokenExchange = undefined; }
  }

  async function sendFcm(target: PushTarget, message: PushMessage): Promise<PushOutcome> {
    const token = await fcmToken();
    const origin = env.TAKO_FCM_HOST ?? "https://fcm.googleapis.com";
    const response = await fetch(`${origin}/v1/projects/${encodeURIComponent(fcm!.projectId)}/messages:send`, {
      method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ message: fcmMessage(target, message) }),
      signal: AbortSignal.timeout(serviceTimeoutMs),
    });
    if (response.status === 200) return "sent";
    if (response.status === 404) return "gone";
    const result = await response.json() as { error?: { status?: string; message?: string; details?: unknown } } | null;
    const error = result?.error;
    if (Array.isArray(error?.details) && error.details.some((detail: { errorCode?: string }) => detail?.errorCode === "UNREGISTERED")) return "gone";
    if (response.status === 400 && error?.status === "INVALID_ARGUMENT" && typeof error.message === "string" && /registration[\s_-]*token/i.test(error.message)) return "gone";
    return "failed";
  }

  let warned = false;
  return {
    configured,
    async sendBadge(target, badge) {
      const count = iconCount(badge);
      if (target.service !== "apns" || count === undefined || !configured.includes("apns")) return "skipped";
      try {
        return await sendApns(target, { type: "alert", priority: 5 }, badgeApnsBody(count));
      } catch {
        return "failed";
      }
    },
    async send(target, message) {
      if (!configured.length && !warned) {
        warned = true;
        log("mobile push: no APNs or FCM credentials on this server; phones get notifications only while the app is open");
      }
      if (!configured.includes(target.service)) return "skipped";
      try {
        if (target.service === "apns" && message.kind === READ_KIND) return await sendApns(target, { type: "background" }, apnsReadBody(message));
        return await (target.service === "apns" ? sendApns(target, { type: "alert", collapse: apnsCollapseId(message.id) }, apnsAlertBody(message)) : sendFcm(target, message));
      } catch {
        return "failed";
      }
    },
    async sendActivity(target, activity) {
      if (target.service !== "apns" || !configured.includes("apns")) return "skipped";
      try {
        return await sendApns(target, { type: "liveactivity", priority: activity.priority }, activityApnsBody(activity));
      } catch {
        return "failed";
      }
    },
  };
}
