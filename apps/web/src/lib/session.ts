import { forgetPageSealPin } from "@/lib/seal-pin";
import { SESSION_PATH, takeBootRead } from "@/state/boot-reads";

export interface EnvironmentDescriptor {
  environmentId: string;
  label: string;
  platform: string;
  version: string;
  capabilities: { api?: number; remoteSessions: true; selfUpdate: "desktop-managed" | "operator" };
}

export type SessionState =
  | { kind: "loopback"; trust?: "service" }
  | { kind: "session"; id: string; label: string; scopes: string[]; expiresAt: number }
  | { kind: "unauthenticated"; error: string }
  | { kind: "unreachable"; error: string };

type SessionProfile = { name?: string; email?: string; avatarUrl?: string; accountFace?: import("../../../../packages/shared/user-avatar").SyncedAccountFace };

export function profileForSession(profile: SessionProfile | undefined, sessionState: SessionState | null): SessionProfile | undefined {
  if (sessionState?.kind === "loopback") return profile;
  return sessionState?.kind === "session" && sessionState.scopes.includes("admin") ? profile : undefined;
}

let inflight: { fetchImpl: typeof fetch; read: Promise<SessionState> } | null = null;

/** Reads the session. Calls made while one read is on its way share its answer: launch asks from a dozen places at once. */
export function readSessionState(fetchImpl: typeof fetch = fetch): Promise<SessionState> {
  if (inflight?.fetchImpl === fetchImpl) return inflight.read;
  const read = fetchSessionState(fetchImpl).finally(() => {
    if (inflight?.read === read) inflight = null;
  });
  inflight = { fetchImpl, read };
  return read;
}

async function fetchSessionState(fetchImpl: typeof fetch): Promise<SessionState> {
  let res: Response;
  try {
    res = await ((fetchImpl === fetch ? takeBootRead(SESSION_PATH) : undefined) ?? fetchImpl(SESSION_PATH, { credentials: "same-origin" }));
  } catch (error) {
    return { kind: "unreachable", error: error instanceof Error ? error.message : String(error) };
  }
  const record = Object(await res.json().catch(() => null)) as Record<string, unknown>;
  if (res.status === 401 || res.status === 403) {
    return { kind: "unauthenticated", error: typeof record.error === "string" ? record.error : `${res.status}` };
  }
  if (!res.ok) return { kind: "unreachable", error: `${res.status} ${res.statusText}` };
  if (record.kind === "session" && typeof record.id === "string") {
    return {
      kind: "session",
      id: record.id,
      label: typeof record.label === "string" ? record.label : "",
      scopes: Array.isArray(record.scopes) ? record.scopes.filter((s): s is string => typeof s === "string") : [],
      expiresAt: typeof record.expiresAt === "number" ? record.expiresAt : 0,
    };
  }
  if (record.kind !== "loopback") return { kind: "unreachable", error: `${res.status} ${res.statusText}` };
  return record.trust === "service" ? { kind: "loopback", trust: "service" } : { kind: "loopback" };
}

export const SERVICE_TRUST_REASON = "this server does not treat this computer as its owner. sign in or pair this browser to continue.";

export function isConnected(state: SessionState | null): boolean {
  return state?.kind === "session" || (state?.kind === "loopback" && state.trust !== "service");
}

export function isOwnerOrAdmin(state: SessionState | null): boolean {
  if (!state) return false;
  return state.kind === "loopback" ? state.trust !== "service" : state.kind === "session" && state.scopes.includes("admin");
}

export function takePairingCodeFromLocation(): string | null {
  const m = /[#&]code=([^&]+)/.exec(location.hash);
  if (!m) return null;
  history.replaceState(null, "", location.pathname + location.search);
  try { return decodeURIComponent(m[1]); } catch { return m[1]; }
}

/** A single-use sign-in credential: taken off the address bar and out of history before anything renders, never shown. */
export function takeBrowserSignInFromLocation(): string | null {
  if (!/[#&]signin=/.test(location.hash)) return null;
  const m = /[#&]signin=(tako_pair_[A-Za-z0-9_-]{43})(?:&|$)/.exec(location.hash);
  history.replaceState(null, "", location.pathname + location.search);
  return m ? m[1] : null;
}

export const BROWSER_SIGN_IN_FAILED = "this sign-in link has expired or was already used. make a new one on your server.";

/** Never trusted on its own; the one-time code still goes to the address itself. */
export function defaultDeviceLabel(userAgent: string = navigator.userAgent): string {
  const browser = /Edg\//.test(userAgent) ? "Edge" : /OPR\//.test(userAgent) ? "Opera" : /Chrome\//.test(userAgent) ? "Chrome" : /Firefox\//.test(userAgent) ? "Firefox" : /Safari\//.test(userAgent) ? "Safari" : "browser";
  const os = /iPhone/.test(userAgent) ? "iPhone" : /iPad/.test(userAgent) ? "iPad" : /Android/.test(userAgent) ? "Android" : /Mac OS X/.test(userAgent) ? "Mac" : /Windows/.test(userAgent) ? "Windows" : /Linux/.test(userAgent) ? "Linux" : "";
  return os ? `${browser} on ${os}` : browser;
}

/** A retry with the same id returns the same session, and nobody who merely shares this address can guess it. */
export function newAttemptId(): string {
  return typeof crypto?.randomUUID === "function" ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 14)}`;
}

export async function pairWithCode(
  input: { code: string; label: string; attemptId?: string; browser?: boolean },
  fetchImpl: typeof fetch = fetch,
): Promise<{ ok: true } | { ok: false; error: string }> {
  let res: Response;
  try {
    res = await fetchImpl("/api/auth/pair", {
      method: "POST",
      credentials: "same-origin",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ code: input.code, label: input.label, cookie: true, attemptId: input.attemptId ?? newAttemptId(), ...(input.browser ? { browser: true } : {}) }),
    });
  } catch (error) {
    return { ok: false, error: `could not reach the server (${error instanceof Error ? error.message : String(error)})` };
  }
  const body: unknown = await res.json().catch(() => ({}));
  if (res.ok) {
    forgetPageSealPin();
    return { ok: true };
  }
  const error = Reflect.get(Object(body), "error");
  return { ok: false, error: typeof error === "string" ? error : `${res.status} ${res.statusText}` };
}

export async function previewBrowserSignIn(credential: string, fetchImpl: typeof fetch = fetch): Promise<{ owner: string } | null> {
  try {
    const res = await fetchImpl("/api/auth/pair", {
      method: "POST",
      credentials: "same-origin",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ code: credential, browser: true, preview: true }),
    });
    const owner: unknown = Reflect.get(Object(await res.json().catch(() => ({}))), "owner");
    return res.ok && typeof owner === "string" && owner ? { owner } : null;
  } catch {
    return null;
  }
}

export function signInWithBrowserGrant(credential: string, attemptId: string, fetchImpl: typeof fetch = fetch): Promise<{ ok: true } | { ok: false; error: string }> {
  return pairWithCode({ code: credential, label: defaultDeviceLabel(), attemptId, browser: true }, fetchImpl);
}

export function reasonWorthShowing(reason: string | undefined): string | null {
  if (!reason) return null;
  if (/through a proxy|loopback host required|cross-origin request|this browser is not signed in|^40[13]$/i.test(reason)) return null;
  return reason;
}
