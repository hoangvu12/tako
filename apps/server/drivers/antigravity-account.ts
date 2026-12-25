import { createHash } from "node:crypto";
import { readFile, stat } from "node:fs/promises";

type Identity = { email: string; method: "login" } | undefined;
const identities = new Map<string, { fingerprint: string; expires: number; result: Promise<Identity> }>();
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function validEmail(value: unknown): string | undefined {
  return typeof value === "string" && value.length <= 254 && EMAIL_PATTERN.test(value) ? value : undefined;
}

export function clearAntigravityAccountCache(tokenPath: string): void {
  identities.delete(tokenPath);
}

/** Read the display email stored by Antigravity CLI 1.5+ (`id_token_email`), or resolve it
 * through Google for token files that omit it; never expose or rewrite tokens. */
export async function antigravityAccount(tokenPath: string): Promise<Identity> {
  try {
    const info = await stat(tokenPath);
    if (!info.isFile() || info.size > 1024 * 1024) return undefined;
    const raw = await readFile(tokenPath, "utf8");
    const fingerprint = createHash("sha256").update(raw).digest("hex");
    const cached = identities.get(tokenPath);
    if (cached?.fingerprint === fingerprint && cached.expires > Date.now()) return cached.result;
    const parsed = JSON.parse(raw) as Record<string, unknown> | null;
    if (!parsed || typeof parsed !== "object") return undefined;

    const cliToken = parsed.token as Record<string, unknown> | undefined;
    const hasCliToken = Boolean(
      cliToken && typeof cliToken === "object"
      && ((typeof cliToken.access_token === "string" && cliToken.access_token.length > 0)
        || (typeof cliToken.refresh_token === "string" && cliToken.refresh_token.length > 0)),
    );
    if (hasCliToken) {
      const storedEmail = validEmail(parsed.id_token_email);
      if (storedEmail) return { email: storedEmail, method: "login" };
    }
    if (!cliToken || typeof cliToken !== "object" || typeof cliToken.access_token !== "string" || !cliToken.access_token) return undefined;
    const expiry = typeof cliToken.expiry === "string" ? Date.parse(cliToken.expiry) : Number.NaN;
    if (Number.isFinite(expiry) && expiry <= Date.now()) return undefined;

    const entry = { fingerprint, expires: Date.now() + 60_000, result: Promise.resolve<Identity>(undefined) };
    entry.result = lookupWithAccessToken(cliToken.access_token).then((account) => {
      if (account) entry.expires = Date.now() + 60 * 60_000;
      return account;
    });
    if (identities.size >= 128) identities.delete(identities.keys().next().value!);
    identities.set(tokenPath, entry);
    return entry.result;
  } catch {
    identities.delete(tokenPath);
    return undefined;
  }
}

async function lookupWithAccessToken(accessToken: string): Promise<Identity> {
  try {
    const identity = await fetch("https://www.googleapis.com/oauth2/v3/userinfo", {
      headers: { Authorization: `Bearer ${accessToken}` }, redirect: "error", signal: AbortSignal.timeout(3_000),
    });
    if (!identity.ok) return undefined;
    const user = await identity.json() as { email?: unknown };
    const email = validEmail(user.email);
    if (!email) return undefined;
    return { email, method: "login" };
  } catch {
    return undefined;
  }
}
