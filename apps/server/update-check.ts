import { createPublicKey, verify } from "node:crypto";
import { existsSync } from "node:fs";
import { join, sep } from "node:path";

import { GITHUB_RELEASES_URL, parseGitHubReleases, type Release } from "../../packages/shared/release-notes.ts";
import { compareVersions, RELEASE_VERSION } from "../../packages/shared/update-guard.ts";
import type { InstallKind, UpdateCheck } from "../../packages/shared/server-update.ts";
export type { InstallKind, UpdateCheck } from "../../packages/shared/server-update.ts";

export function installKind(input: {
  desktopManaged: boolean;
  serverRoot: string;
  exists?: (path: string) => boolean;
}): InstallKind {
  const exists = input.exists ?? existsSync;
  if (input.desktopManaged) return "desktop";
  if (input.serverRoot.split(sep).includes("node_modules")) return "npm";
  if ([join(input.serverRoot, ".."), join(input.serverRoot, "..", "..")].some((dir) => exists(join(dir, ".git")))) return "git";
  return "unknown";
}

export const RELEASES_PAGE = "https://github.com/hoangvu12/tako/releases";
/** the signed desktop release manifest: `{ v: 1, signature: "r1.<kid>.<manifest>.<sig>" }`, written by scripts/release-manifest.ts */
export const DESKTOP_MANIFEST_URL = `${RELEASES_PAGE}/download/feed/latest.json`;
export const DESKTOP_DOWNLOAD_URL = RELEASES_PAGE;

export const DESKTOP_RELEASE_KEYS: readonly { kid: string; x: string }[] = [
  { kid: "nightly-2026-12", x: "YoWj-lmUhEIsImxR8izZQK3mQ2mMr6HvuloIYwmMprQ" },
];

export function verifiedDesktopRelease(body: unknown, keys: readonly { kid: string; x: string }[] = DESKTOP_RELEASE_KEYS): { version: string; sha256: string } | null {
  const signature = body && typeof body === "object" ? (body as { signature?: unknown }).signature : undefined;
  if (typeof signature !== "string") return null;
  const parts = signature.trim().split(".");
  if (parts.length !== 4 || parts[0] !== "r1" || !/^[A-Za-z0-9_-]+$/.test(parts[2]!) || !/^[A-Za-z0-9_-]+$/.test(parts[3]!)) return null;
  const key = keys.find((item) => item.kid === parts[1]);
  if (!key) return null;
  try {
    const publicKey = createPublicKey({ key: { kty: "OKP", crv: "Ed25519", x: key.x }, format: "jwk" });
    if (!verify(null, Buffer.from(parts.slice(0, 3).join(".")), publicKey, Buffer.from(parts[3]!, "base64url"))) return null;
    const manifest = JSON.parse(Buffer.from(parts[2]!, "base64url").toString("utf8")) as { v?: unknown; kind?: unknown; version?: unknown; sha256?: unknown };
    return manifest.v === 1 && manifest.kind === "desktop" && typeof manifest.version === "string" && RELEASE_VERSION.test(manifest.version)
      && typeof manifest.sha256 === "string" && /^[a-f0-9]{64}$/.test(manifest.sha256) ? { version: manifest.version, sha256: manifest.sha256 } : null;
  } catch {
    return null;
  }
}

export function verifiedDesktopVersion(body: unknown, keys: readonly { kid: string; x: string }[] = DESKTOP_RELEASE_KEYS): string | null {
  return verifiedDesktopRelease(body, keys)?.version ?? null;
}

export function newerVersion(a: string, b: string): boolean {
  return RELEASE_VERSION.test(a) && RELEASE_VERSION.test(b) && compareVersions(a, b) > 0;
}

const RELEASE_CHECK_TTL_MS = 60 * 60_000;
let desktopCache: { at: number; latest: string | null } | null = null;

export function createUpdateChecker(options: {
  current: string;
  install: InstallKind;
  fetch?: typeof fetch;
  now?: () => number;
  manifestUrl?: string;
  keys?: readonly { kid: string; x: string }[];
}) {
  const now = options.now ?? Date.now;
  return async function check(): Promise<UpdateCheck> {
    const base: UpdateCheck = { current: options.current, install: options.install, available: false };
    if (options.install !== "desktop" && options.install !== "npm") return base;
    if (!desktopCache || now() - desktopCache.at >= RELEASE_CHECK_TTL_MS) {
      const response = await (options.fetch ?? fetch)(options.manifestUrl ?? DESKTOP_MANIFEST_URL, { redirect: "follow", signal: AbortSignal.timeout(10_000), headers: { accept: "application/json" } });
      if (response.status === 404) desktopCache = { at: now(), latest: null };
      else if (!response.ok) throw new Error(`the release manifest answered ${response.status}`);
      else desktopCache = { at: now(), latest: verifiedDesktopVersion(await response.json().catch(() => null), options.keys) };
    }
    const latest = desktopCache.latest;
    if (options.install === "npm") {
      if (!latest) return base;
      return newerVersion(latest, options.current)
        ? { ...base, latest, available: true, releaseUrl: `${RELEASES_PAGE}/tag/v${latest}`, command: "tako update", restart: true }
        : { ...base, latest };
    }
    return latest && newerVersion(latest, options.current) ? { ...base, latest, available: true, releaseUrl: DESKTOP_DOWNLOAD_URL } : base;
  };
}

export function resetDesktopUpdateCacheForTests() { desktopCache = null; }

/** https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api#exceeding-the-rate-limit */
function refusedUntil({ status, headers }: Response, now: number): number | null {
  if (status !== 403 && status !== 429) return null;
  const waitSeconds = Number(headers.get("retry-after")), limitStartsAgain = Number(headers.get("x-ratelimit-reset")) * 1_000;
  if (waitSeconds > 0) return now + waitSeconds * 1_000;
  return headers.get("x-ratelimit-remaining") === "0" && limitStartsAgain > now ? limitStartsAgain : now + 60_000;
}

/** GitHub allows 60 unauthenticated REST reads an hour per IP. */
export function createChangelogReader(options: { fetch?: typeof fetch; now?: () => number } = {}) {
  const now = options.now ?? Date.now;
  let cached: { at: number; releases: Release[] } | null = null;
  let reading: Promise<Release[]> | null = null;
  let askAgainAt = -Infinity;
  return function releases(): Promise<Release[]> {
    if (cached && now() - cached.at < RELEASE_CHECK_TTL_MS) return Promise.resolve(cached.releases);
    if (now() < askAgainAt) return Promise.resolve(cached?.releases ?? []);
    reading ??= (options.fetch ?? fetch)(GITHUB_RELEASES_URL, { redirect: "error", signal: AbortSignal.timeout(10_000), headers: { accept: "application/json" } })
      .then(async (response) => {
        if (response.status === 404) return [];
        askAgainAt = refusedUntil(response, now()) ?? askAgainAt;
        if (!response.ok) throw new Error(`the changelog answered ${response.status}`);
        const list: unknown = await response.json();
        if (!Array.isArray(list)) throw new Error("the changelog did not answer with a list");
        const releases = parseGitHubReleases(list);
        if (list.length && !releases.length) throw new Error("the changelog's releases could not be read");
        return releases;
      })
      .then((list) => { cached = { at: now(), releases: list }; return list; }, () => cached?.releases ?? [])
      .finally(() => { reading = null; });
    return reading;
  };
}
