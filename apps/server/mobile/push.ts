import { createPrivateKey, sign, type KeyObject } from "node:crypto";
import { readFileSync } from "node:fs";
import type { PushService } from "../../../packages/shared/mobile-link.ts";

/** What a push carries: never a message body in the clear. The preview line goes sealed to the phone's own key, so only
 * that phone shows what was said; Google sees who wrote. */
export interface PushMessage {
  id: string;
  kind: string;
  title: string;
  botId: string;
  botName: string;
  threadId: string;
  environmentId?: string;
  requestId?: string;
  sealed?: string;
  badge?: number;
  ids?: string[];
}

export interface PushTarget {
  service: PushService;
  token: string;
  draws?: boolean;
}

/** `gone`: the service says the token is dead, so the phone's registration is dropped. `refused`: the service turned the
 * push down for a reason sending it again will not fix, so it is not retried; the registration is kept. */
export type PushOutcome = "sent" | "gone" | "failed" | "refused" | "skipped";

export interface PushSender {
  configured: readonly PushService[];
  send(target: PushTarget, message: PushMessage): Promise<PushOutcome>;
}

export const SERVICE_TIMEOUT_MS = 6_000;

function jwt(header: object, claims: object, key: KeyObject): string {
  const input = [header, claims].map((part) => Buffer.from(JSON.stringify(part)).toString("base64url")).join(".");
  const signature = sign("sha256", Buffer.from(input), key);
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

const badgeOf = ({ badge }: PushMessage) => badge !== undefined && Number.isSafeInteger(badge) && badge >= 0 ? Math.min(badge, 9999) : undefined;

export const TEST_KIND = "test";
const clearLine = (message: PushMessage) => message.kind === TEST_KIND ? message.title : "New message";

export const READ_KIND = "read";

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
  fetch?: typeof globalThis.fetch;
  now?: () => number;
  readFile?: (path: string) => string | Buffer;
  log?: (message: string) => void;
  serviceTimeoutMs?: number;
} = {}): PushSender {
  const serviceTimeoutMs = deps.serviceTimeoutMs ?? SERVICE_TIMEOUT_MS;
  const readFile = deps.readFile ?? readFileSync;
  const now = deps.now ?? Date.now;
  const log = deps.log ?? console.warn;
  const fetch = deps.fetch ?? globalThis.fetch;
  const configured: PushService[] = [];
  let fcm: { key: KeyObject; projectId: string; email: string; tokenUri: string } | undefined;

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
    async send(target, message) {
      if (!configured.includes(target.service)) {
        if (!warned) {
          warned = true;
          log("mobile push: no FCM credentials on this server; phones get notifications only while the app is open");
        }
        return "skipped";
      }
      try {
        return await sendFcm(target, message);
      } catch {
        return "failed";
      }
    },
  };
}
