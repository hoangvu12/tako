// SHA256SUMS over a release's installers, and latest.json, whose signature (TAKO_RELEASE_SIGNING_KEY, the release
// environment only) vouches for the version and the sums.
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { parseReleaseKeys, PINNED_RELEASE_KEYS, signRelease, verifyRelease } from "../apps/server/release-signing.ts";
import { RELEASE_VERSION } from "../packages/shared/update-guard.ts";

/** the versioned files the apps update from and their block maps, and the stable names the download page links to (the same bytes) */
export const INSTALLER = /^Tako-\d+\.\d+\.\d+(-[a-z0-9]+)?(-setup)?\.(dmg|zip|exe|AppImage|deb)$|^Tako-\d+\.\d+\.\d+-(win-)?(arm64|x64|amd64|x86_64)\.(dmg|zip|AppImage|deb)$|^Tako(-intel)?\.dmg$|^Tako-setup\.exe$|^Tako-amd64\.deb$|^Tako\.(AppImage|apk)$|^Tako-windows\.zip$|^tako(-\d+\.\d+\.\d+)?\.tgz$|^Tako-\d+\.\d+\.\d+-(arm64\.zip|x64\.zip|setup\.exe|x86_64\.AppImage)\.blocks$/;

export function sha256sums(dir: string): string {
  const files = readdirSync(dir).filter(name => INSTALLER.test(name) && statSync(join(dir, name)).isFile()).sort();
  if (!files.length) throw new Error(`no installers in ${dir}`);
  return files.map(name => `${createHash("sha256").update(readFileSync(join(dir, name))).digest("hex")}  ${name}`).join("\n") + "\n";
}

/** `extras` (scripts/release-assets.ts releaseExtras: android, cli) ride beside the signature, each checkable
 * against its SHA256SUMS line */
export function releaseManifest(sums: string, version: string, signingKey: string, now = Date.now(), extras: object = {}) {
  if (!RELEASE_VERSION.test(version)) throw new Error(`not a release version: ${version}`);
  const sha256 = createHash("sha256").update(sums).digest("hex");
  const signature = signRelease({ kind: "desktop", name: "Tako", version, sha256, signedAt: now }, signingKey);
  // a key the apps do not pin would announce a release nobody hears about: refuse it here
  verifyRelease(signature, { kind: "desktop", sha256 }, [...PINNED_RELEASE_KEYS, ...parseReleaseKeys(process.env.TAKO_RELEASE_PUBLIC_KEYS)]);
  return { v: 1, version, sha256sums: sha256, signature, ...extras };
}
