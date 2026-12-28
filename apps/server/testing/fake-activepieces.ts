import { createHash, randomBytes } from "node:crypto";

import type { AppListing } from "../../../packages/shared/connected-apps.ts";
import type { AppActions, AppSignInSpec } from "../app-actions/contract.ts";

const CALENDAR: AppSignInSpec = {
  package: "@activepieces/piece-google-calendar",
  authorizeUrl: "https://accounts.google.com/o/oauth2/auth",
  tokenUrl: "https://oauth2.googleapis.com/token",
  scopes: ["https://www.googleapis.com/auth/calendar.events", "email"],
  pkce: true,
  parameters: { access_type: "offline", prompt: "consent" },
};
const DRIVE: AppSignInSpec = { ...CALENDAR, package: "@activepieces/piece-google-drive", scopes: ["https://www.googleapis.com/auth/drive", "email"], pkce: false };
const SHEETS: AppSignInSpec = { ...DRIVE, package: "@activepieces/piece-google-sheets", scopes: ["https://www.googleapis.com/auth/spreadsheets", "https://www.googleapis.com/auth/drive", "email"] };
const HELPDESK: AppSignInSpec = {
  package: "@activepieces/piece-helpdesk",
  authorizeUrl: "https://{subdomain}.helpdesk.example/oauth/authorize",
  tokenUrl: "https://{subdomain}.helpdesk.example/oauth/token",
  scopes: ["read", "{extra_scope}"],
  pkce: false,
  parameters: { audience: "" },
};
const APPS: AppListing[] = [
  { id: "googlecalendar", label: "Google Calendar", about: "", categories: [], logo: "", ways: [{ kind: "sign-in", fields: [] }], actions: 1, signInCompany: { name: "Google", ticked: true } },
  { id: "googledrive", label: "Google Drive", about: "", categories: [], logo: "", ways: [{ kind: "sign-in", fields: [] }], actions: 1, signInCompany: { name: "Google", ticked: true } },
  { id: "googlesheets", label: "Google Sheets", about: "", categories: [], logo: "", ways: [{ kind: "sign-in", fields: [] }], actions: 1, signInCompany: { name: "Google", ticked: true } },
  { id: "helpdesk", label: "Helpdesk", about: "", categories: [], logo: "", actions: 1, ways: [{ kind: "sign-in", fields: [
    { name: "subdomain", label: "Subdomain", kind: "text", required: true }, { name: "extra_scope", label: "Extra scope", kind: "text", required: false },
  ] }] },
  { id: "notes", label: "Notes", about: "", categories: [], logo: "", actions: 1, ways: [{ kind: "key", fields: [
    { name: "site", label: "Site", kind: "text", required: true }, { name: "key", label: "Key", kind: "secret", required: true },
  ] }] },
];

export function fakeActivepieces() {
  const codes = new Map<string, { person: string; challenge: string | null; granted: string }>();
  const people = new Map<string, string>();
  const refreshTokens = new Map<string, string>();
  const secrets = new Set<string>();
  const secret = (prefix: string) => {
    const made = `${prefix}-${randomBytes(12).toString("hex")}`;
    secrets.add(made);
    return made;
  };
  const state = { renewals: 0, down: false, refusals: "status" as "status" | "in-data" | "unexplained", appsDown: false, eachRenewalKeyOnce: false, lifetimeSeconds: 3_600, googleSplit: false, claims: [] as Record<string, unknown>[] };

  const access = (person: string) => {
    const token = secret("access");
    people.set(token, person);
    return token;
  };
  const answer = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

  const refused = (error_description: string) => {
    if (state.refusals === "status") return answer(400, { error: "invalid_grant", error_description });
    return answer(200, { claimed_at: 1_790_000_000, data: state.refusals === "in-data" ? { ok: false, error: "invalid_code" } : {} });
  };

  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    if (url.origin !== "https://secrets.activepieces.com") throw new Error(`unexpected request to ${url.origin}`);
    if (state.down) throw new TypeError("fetch failed");
    if (url.pathname === "/apps") return answer(200, { ...Object.fromEntries([CALENDAR, DRIVE, SHEETS].map((spec) => [spec.package, { clientId: state.googleSplit && spec === SHEETS ? "sheets-client" : "calendar-client" }])), [HELPDESK.package]: { clientId: "helpdesk-client" } });
    const body = JSON.parse(String(init?.body)) as Record<string, string | undefined>;
    if (url.pathname === "/claim") {
      state.claims.push(body);
      const known = codes.get(body.code ?? "");
      codes.delete(body.code ?? "");
      const verified = !known?.challenge || createHash("sha256").update(body.codeVerifier ?? "").digest("base64url") === known.challenge;
      if (!known || !verified) return refused("Malformed auth code.");
      const refresh = secret("refresh");
      refreshTokens.set(refresh, known.person);
      return answer(200, { access_token: access(known.person), refresh_token: refresh, expires_in: state.lifetimeSeconds, token_type: "Bearer", scope: known.granted });
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
    state.renewals++;
    const person = refreshTokens.get(body.refreshToken ?? "");
    if (!person) return refused("Token has been expired or revoked.");
    if (!state.eachRenewalKeyOnce) return answer(200, { access_token: access(person), expires_in: state.lifetimeSeconds, token_type: "Bearer" });
    refreshTokens.delete(body.refreshToken!);
    const next = secret("refresh");
    refreshTokens.set(next, person);
    return answer(200, { access_token: access(person), refresh_token: next, expires_in: state.lifetimeSeconds, token_type: "Bearer" });
  }) as typeof fetch;

  const actions = {
    apps: () => APPS,
    signInSpec: (app: string) => ({ googlecalendar: CALENDAR, googledrive: DRIVE, googlesheets: SHEETS, helpdesk: HELPDESK } as Record<string, AppSignInSpec>)[app],
    accessFor: (_app, credentials) => (credentials.way === "key" ? { type: "CUSTOM_AUTH", props: credentials.values } : { type: "CLOUD_OAUTH2", ...credentials.tokens, props: credentials.values }),
    check: async (_app, given) => {
      if (state.appsDown) throw new Error("fetch failed");
      const key = (given.props as { key?: string } | undefined)?.key;
      if (key !== undefined) return key.startsWith("good-") ? { ok: true, identity: `${key.split("-")[1]}@example.test` } : { ok: false, message: "Notes doesn't know this key." };
      const person = people.get(String(given.access_token));
      return person ? { ok: true, identity: person } : { ok: false, message: "Not signed in." };
    },
  } as Partial<AppActions> as AppActions;

  return {
    fetch: fetchImpl, actions, state, secrets,
    rawCodeAt(url: string, person: string, refused: readonly string[] = []): string {
      const code = `4/${secret("code")}+%`;
      const asked = new URL(url).searchParams;
      const granted = asked.get("scope")!.split(" ").filter((scope) => !refused.includes(scope)).map((scope) => (scope === "email" ? "openid https://www.googleapis.com/auth/userinfo.email" : scope));
      codes.set(code, { person, challenge: asked.get("code_challenge"), granted: granted.join(" ") });
      return code;
    },
    revokeEverything(): void {
      refreshTokens.clear();
      people.clear();
    },
  };
}
export type FakeActivepieces = ReturnType<typeof fakeActivepieces>;
