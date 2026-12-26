import { describe, expect, it, vi } from "vite-plus/test";

import {
  isConnected, isOwnerOrAdmin, pairWithCode, profileForSession, readSessionState, reasonWorthShowing, SERVICE_TRUST_REASON,
  takePairingCodeFromLocation,
  type SessionState,
} from "./session";

describe("what the pair page says about why it was shown", () => {
  it("stays quiet for the ordinary no-session case and repeats anything else", () => {
    expect(reasonWorthShowing("forbidden: this request came through a proxy (pair this device to use the server remotely)")).toBeNull();
    expect(reasonWorthShowing("forbidden: loopback host required (pair this device to use the server remotely)")).toBeNull();
    expect(reasonWorthShowing("unauthorized: this browser is not signed in. Open the sign-in link that tako serve or tako pair prints on this computer, or pair it with a code from Settings → Computer → Advanced → Use in a browser")).toBeNull();
    expect(reasonWorthShowing("403")).toBeNull();
    expect(reasonWorthShowing(undefined)).toBeNull();
    expect(reasonWorthShowing("unauthorized: this session has expired or was revoked; pair this device again")).toMatch(/expired or was revoked/);
  });
});

describe("the code in a pairing link", () => {
  it("is read and taken off the address bar", () => {
    const replaceState = vi.fn();
    vi.stubGlobal("history", { replaceState });
    vi.stubGlobal("location", { pathname: "/pair", search: "", hash: "#code=ABCD-EFGH-JKLM" });
    expect(takePairingCodeFromLocation()).toBe("ABCD-EFGH-JKLM");
    expect(replaceState).toHaveBeenCalledWith(null, "", "/pair");
    vi.unstubAllGlobals();
  });

  it("reads a damaged pairing link as the wrong code it is", () => {
    vi.stubGlobal("history", { replaceState: vi.fn() });
    vi.stubGlobal("location", { pathname: "/pair", search: "", hash: "#code=ABCD%E0%A4%A" });
    expect(takePairingCodeFromLocation()).toBe("ABCD%E0%A4%A");
    vi.unstubAllGlobals();
  });
});

describe("pairing with a code", () => {
  const code = "ABCD-EFGH-JKLM";
  it("is always redeemed into this browser's cookie, with the page's one attempt id", async () => {
    const requests: Array<{ path: string; body: unknown }> = [];
    const server = (async (path: string, init?: RequestInit) => {
      requests.push({ path, body: init?.body ? JSON.parse(String(init.body)) : undefined });
      return new Response(JSON.stringify({ session: {} }), { status: 200 });
    }) as unknown as typeof fetch;
    const input = { code, label: "Chrome on Mac", attemptId: "attempt-page-0001" };
    expect(await pairWithCode(input, server)).toEqual({ ok: true });
    expect(await pairWithCode(input, server)).toEqual({ ok: true });
    expect(requests.map((r) => r.path)).toEqual(["/api/auth/pair", "/api/auth/pair"]);
    for (const request of requests) expect(request.body).toMatchObject({ code, cookie: true, attemptId: "attempt-page-0001" });
    const spent = (async () => new Response(JSON.stringify({ error: "pairing code is wrong or has expired" }), { status: 401 })) as unknown as typeof fetch;
    expect(await pairWithCode({ ...input, attemptId: "attempt-page-0002" }, spent)).toEqual({ ok: false, error: "pairing code is wrong or has expired" });
  });
});

describe("who the served UI is on its own machine", () => {
  const answer = (body: unknown) => (async () => new Response(JSON.stringify(body), { status: 200 })) as unknown as typeof fetch;
  it("is the owner on loopback unless the server says local requests are only a service", async () => {
    const owner = await readSessionState(answer({ kind: "loopback", scopes: ["admin", "client"] }));
    expect(owner).toEqual({ kind: "loopback" });
    expect(isOwnerOrAdmin(owner)).toBe(true);
    const service = await readSessionState(answer({ kind: "loopback", scopes: ["client"], trust: "service" }));
    expect(service).toEqual({ kind: "loopback", trust: "service" });
    expect(isOwnerOrAdmin(service)).toBe(false);
    expect(isOwnerOrAdmin({ kind: "session", id: "s", label: "l", scopes: ["client"], expiresAt: 1 })).toBe(false);
    expect(isOwnerOrAdmin({ kind: "session", id: "s", label: "l", scopes: ["admin", "client"], expiresAt: 1 })).toBe(true);
    expect(isOwnerOrAdmin({ kind: "unauthenticated", error: "pair" })).toBe(false);
    expect(isOwnerOrAdmin(null)).toBe(false);
  });

  it("is nobody behind a network's own login page", async () => {
    const loginPage = (async () => new Response("<html>Sign in to the Wi-Fi</html>", { status: 200 })) as unknown as typeof fetch;
    const state = await readSessionState(loginPage);
    expect(state.kind).toBe("unreachable");
    expect(isConnected(state)).toBe(false);
  });

  it.each([{}, false, null, [], "ok", { status: "login required" }, { kind: "session" }, { trust: "service" }])("is nobody when the answer %j names no session", async (body) => {
    const state = await readSessionState(answer(body));
    expect(state.kind).toBe("unreachable");
    expect(isConnected(state)).toBe(false);
    expect(isOwnerOrAdmin(state)).toBe(false);
  });
});

describe("the profile shown for a signed-in session", () => {
  const owner = { name: "Owner", email: "owner@example.test", avatarUrl: "/owner.png" };

  it("does not show the configured owner while the session is still loading", () => {
    expect(profileForSession(owner, null)).toBeUndefined();
  });

  it("does not show the configured owner when the session cannot be verified", () => {
    const sessions: SessionState[] = [
      { kind: "unauthenticated", error: "pair" },
      { kind: "unreachable", error: "offline" },
    ];
    for (const session of sessions) {
      expect(profileForSession(owner, session)).toBeUndefined();
    }
  });

  it("shows the configured profile to a device with full access, and not to a chat-only one", () => {
    const device = { kind: "session", id: "s", label: "iPad", expiresAt: 1 } as const;
    expect(profileForSession(owner, { ...device, scopes: ["admin", "client"] })).toBe(owner);
    expect(profileForSession(owner, { ...device, scopes: ["client"] })).toBeUndefined();
  });

  it("keeps the configured profile for loopback sessions", () => {
    expect(profileForSession(owner, { kind: "loopback" })).toBe(owner);
  });
});

describe("an SSH tunnel to a server that treats local requests as a service", () => {
  it("is not connected, so the app sends it to sign in, and says why", () => {
    expect(isConnected({ kind: "loopback" })).toBe(true);
    expect(isConnected({ kind: "loopback", trust: "service" })).toBe(false);
    expect(isConnected({ kind: "session", id: "s", label: "l", scopes: ["client"], expiresAt: 1 })).toBe(true);
    expect(isConnected({ kind: "unauthenticated", error: "pair" })).toBe(false);
    expect(isConnected(null)).toBe(false);
    expect(reasonWorthShowing(SERVICE_TRUST_REASON)).toBe(SERVICE_TRUST_REASON);
  });
});
