import { join, sep } from "node:path";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { generateKeyPairSync } from "node:crypto";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";

import { PINNED_RELEASE_KEYS, signRelease } from "./release-signing.ts";
import { releaseManifest, sha256sums } from "../../scripts/release-manifest.ts";
import { createChangelogReader, createUpdateChecker, DESKTOP_DOWNLOAD_URL, DESKTOP_MANIFEST_URL, DESKTOP_RELEASE_KEYS, installKind, newerVersion,
  resetDesktopUpdateCacheForTests, verifiedDesktopVersion, type InstallKind } from "./update-check.ts";

afterEach(() => { vi.unstubAllGlobals(); resetDesktopUpdateCacheForTests(); });

const pair = generateKeyPairSync("ed25519");
const testKey = { kid: "rel-test", x: pair.publicKey.export({ format: "jwk" }).x! };
const signingKey = `rel-test:${pair.privateKey.export({ format: "der", type: "pkcs8" }).toString("base64url")}`;
const sign = (version: string, kind: "desktop" | "vps-package" = "desktop") =>
  ({ v: 1, signature: signRelease({ kind, name: "Tako", version, sha256: "a".repeat(64), signedAt: 1 }, signingKey) });

describe("server update check", () => {
  it("tells how this server was installed", () => {
    const none = () => false;
    const root = ["", "srv", "Tako", "server"].join(sep);
    expect(installKind({ desktopManaged: true, serverRoot: root, exists: () => true })).toBe("desktop");
    expect(installKind({
      desktopManaged: false, exists: none,
      serverRoot: ["", "usr", "lib", "node_modules", "tako", "dist-server"].join(sep),
    })).toBe("npm");
    expect(installKind({ desktopManaged: false, serverRoot: root, exists: (path) => path === join(root, "..", ".git") })).toBe("git");
    expect(installKind({ desktopManaged: false, serverRoot: root, exists: none })).toBe("unknown");
  });

  it("never checks public feeds or suggests upstream install commands for a git checkout or an install it can't name", async () => {
    const fetchRelease = vi.fn(async () => new Response(JSON.stringify({
      tag_name: "v999.0.0", html_url: "https://github.com/hoangvu12/tako/releases/tag/v999.0.0",
    })));
    vi.stubGlobal("fetch", fetchRelease);
    const installs: InstallKind[] = ["git", "unknown"];
    for (const install of installs) {
      const check = createUpdateChecker({ current: "0.1.141", install });
      expect(await check()).toEqual({ current: "0.1.141", install, available: false });
      expect(await check()).not.toHaveProperty("command");
    }
    expect(fetchRelease).not.toHaveBeenCalled();
  });
});

describe("desktop update check", () => {
  it("pins the same release keys as the cloud service", () => {
    expect(DESKTOP_RELEASE_KEYS).toEqual(PINNED_RELEASE_KEYS);
  });

  it("offers a newer signed desktop release and points only at the download page", async () => {
    const fetchManifest = vi.fn(async () => new Response(JSON.stringify(sign("0.1.150"))));
    const check = createUpdateChecker({ current: "0.1.141", install: "desktop", fetch: fetchManifest, keys: [testKey] });
    expect(await check()).toEqual({ current: "0.1.141", install: "desktop", available: true, latest: "0.1.150", releaseUrl: DESKTOP_DOWNLOAD_URL });
    expect(fetchManifest).toHaveBeenCalledWith(DESKTOP_MANIFEST_URL, expect.objectContaining({ redirect: "follow" }));
    expect(await check()).toMatchObject({ available: true });
    expect(fetchManifest).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["an older release", () => sign("0.1.100")],
    ["the same release", () => sign("0.1.141")],
    ["another kind of artifact", () => sign("0.1.150", "vps-package")],
    ["an unknown key", () => ({ v: 1, signature: sign("0.1.150").signature.replace("r1.rel-test.", "r1.rel-other.") })],
    ["a tampered version", () => { const parts = sign("0.1.150").signature.split("."); parts[2] = Buffer.from(JSON.stringify({ v: 1, kind: "desktop", name: "Tako", version: "9.9.9", sha256: "a".repeat(64), signedAt: 1 })).toString("base64url"); return { v: 1, signature: parts.join(".") }; }],
    ["an unsigned answer", () => ({ v: 1, version: "9.9.9" })],
  ])("offers nothing for %s", async (_name, body) => {
    const check = createUpdateChecker({ current: "0.1.141", install: "desktop", fetch: async () => new Response(JSON.stringify(body())), keys: [testKey] });
    expect(await check()).toEqual({ current: "0.1.141", install: "desktop", available: false });
  });

  it("is quiet before the first release is published and says so when the site fails", async () => {
    expect(await createUpdateChecker({ current: "0.1.141", install: "desktop", fetch: async () => new Response("", { status: 404 }) })()).toMatchObject({ available: false });
    resetDesktopUpdateCacheForTests();
    await expect(createUpdateChecker({ current: "0.1.141", install: "desktop", fetch: async () => new Response("", { status: 502 }) })()).rejects.toThrow("502");
  });

  it("tells an npm install the signed release and that tako update installs it", async () => {
    const fetchManifest = vi.fn(async () => new Response(JSON.stringify(sign("0.2.33"))));
    expect(await createUpdateChecker({ current: "0.2.31", install: "npm", fetch: fetchManifest, keys: [testKey] })()).toEqual({
      current: "0.2.31", install: "npm", latest: "0.2.33", available: true,
      releaseUrl: "https://github.com/hoangvu12/tako/releases/tag/v0.2.33", command: "tako update", restart: true,
    });
    expect(fetchManifest).toHaveBeenCalledWith(DESKTOP_MANIFEST_URL, expect.objectContaining({ redirect: "follow" }));
    expect(await createUpdateChecker({ current: "0.2.33", install: "npm", fetch: fetchManifest, keys: [testKey] })())
      .toEqual({ current: "0.2.33", install: "npm", latest: "0.2.33", available: false });
    resetDesktopUpdateCacheForTests();
    const forged = async () => new Response(JSON.stringify({ v: 1, version: "9.9.9", signature: sign("9.9.9").signature.replace("r1.rel-test.", "r1.rel-other.") }));
    expect(await createUpdateChecker({ current: "0.2.31", install: "npm", fetch: forged, keys: [testKey] })()).toEqual({ current: "0.2.31", install: "npm", available: false });
  });

  it("compares plain versions only", () => {
    expect(newerVersion("0.2.0", "0.1.999")).toBe(true);
    expect(newerVersion("0.1.10", "0.1.9")).toBe(true);
    expect(newerVersion("0.1.9", "0.1.10")).toBe(false);
    expect(newerVersion("1.0.0-beta", "0.1.0")).toBe(false);
    expect(verifiedDesktopVersion(null)).toBeNull();
  });

  it("builds a manifest over the installers that the app accepts", () => {
    const dir = mkdtempSync(join(tmpdir(), "tako-release-"));
    writeFileSync(join(dir, "Tako-0.1.150-arm64.dmg"), "mac");
    writeFileSync(join(dir, "Tako-0.1.150-setup.exe"), "win");
    writeFileSync(join(dir, "Tako.dmg"), "mac");
    writeFileSync(join(dir, "Tako.apk"), "android");
    writeFileSync(join(dir, "notes.txt"), "ignored");
    const sums = sha256sums(dir);
    expect(sums.trim().split("\n").map((line) => line.split("  ")[1])).toEqual(["Tako-0.1.150-arm64.dmg", "Tako-0.1.150-setup.exe", "Tako.apk", "Tako.dmg"]);
    vi.stubEnv("TAKO_RELEASE_PUBLIC_KEYS", `${testKey.kid}:${testKey.x}`);
    const manifest = releaseManifest(sums, "0.1.150", signingKey);
    vi.unstubAllEnvs();
    expect(verifiedDesktopVersion(manifest, [testKey])).toBe("0.1.150");
    expect(() => releaseManifest(sums, "0.1.150", signingKey)).toThrow();
  });
});

describe("changelog reader", () => {
  const answer = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  const list = [{ tag_name: "v0.2.32", body: "### Changes\n- Check for updates on the phone" }];

  it("reads the release notes once an hour, and a missing list is no releases", async () => {
    let at = 0;
    const fetchImpl = vi.fn(async (_url: string) => answer(404, { error: "not found" }));
    const read = createChangelogReader({ fetch: fetchImpl as unknown as typeof fetch, now: () => at });
    expect(await read()).toEqual([]);
    expect(await read()).toEqual([]);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(fetchImpl.mock.calls[0]![0]).toBe("https://api.github.com/repos/hoangvu12/tako/releases?per_page=30");
    at = 61 * 60_000;
    fetchImpl.mockImplementation(async (_url: string) => answer(200, list));
    expect((await read()).map((release) => release.version)).toEqual(["0.2.32"]);
  });

  it.each([["no JSON", () => new Response("<html>")], ["no list", () => Response.json({ message: "later" })], ["only releases it can't read", () => Response.json([null, { name: "no version" }])]])("keeps the last good list when the answer holds %s", async (_case, broken) => {
    let at = 0, bad = false;
    const read = createChangelogReader({ fetch: (async () => bad ? broken() : answer(200, list)) as unknown as typeof fetch, now: () => at });
    await read();
    bad = true; at = 2 * 60 * 60_000;
    expect(await read()).toHaveLength(1);
  });

  it.each([
    ["the time its limit starts again", 403, { "x-ratelimit-remaining": "0", "x-ratelimit-reset": String(40 * 60) }, 40 * 60_000],
    ["the seconds to wait", 429, { "retry-after": "90" }, 90_000],
    ["no waiting time", 403, {}, 60_000],
  ])("leaves GitHub alone after a refusal that names %s, and answers with what it read last", async (_case, status, headers, waitMs) => {
    for (const before of [[], ["0.2.32"]]) {
      let at = 0, asked = 0, refuses = before.length === 0;
      const read = createChangelogReader({ now: () => at, fetch: (async () => { asked++; return refuses ? new Response("{}", { status, headers }) : answer(200, list); }) as unknown as typeof fetch });
      const versions = async () => (await read()).map((release) => release.version);
      if (before.length) { at = -61 * 60_000; await versions(); refuses = true; at = 0; }
      asked = 0;
      expect(await versions()).toEqual(before);
      at = waitMs - 1;
      expect(await versions()).toEqual(before);
      expect(asked).toBe(1);
      refuses = false; at = waitMs;
      expect(await versions()).toEqual(["0.2.32"]);
      expect(asked).toBe(2);
    }
  });

  it("keeps the last good list when a read fails, and never throws", async () => {
    let at = 0, fail = false;
    const fetchImpl = async () => { if (fail) throw new Error("offline"); return answer(200, list); };
    const read = createChangelogReader({ fetch: fetchImpl as unknown as typeof fetch, now: () => at });
    expect(await read()).toHaveLength(1);
    fail = true; at = 2 * 60 * 60_000;
    expect(await read()).toHaveLength(1);
    const fresh = createChangelogReader({ fetch: (async () => answer(500, {})) as unknown as typeof fetch });
    expect(await fresh()).toEqual([]);
  });
});
