import { createHash } from "node:crypto";
import { basename } from "node:path";

import { canonicalJson } from "../../packages/shared/package-format.ts";

const LOCAL_NAME = /(?:^|\.)(?:localhost|local|lan|home|internal|ts\.net)$/iu;

function privateAddress(host: string): boolean {
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/u.exec(host);
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])];
    return a === 127 || a === 10 || a === 0 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254) || (a === 100 && b >= 64 && b <= 127);
  }
  const v6 = host.toLowerCase();
  return v6 === "::1" || v6 === "::" || /^f[cd][0-9a-f]{2}:/u.test(v6) || /^fe[89ab][0-9a-f]:/u.test(v6);
}

/** Fixtures only: loopback stand-ins for public services ("127.0.0.1:4321,…"), which every fixture place reaches. */
function testReachable(url: string): boolean {
  const hosts = process.env.DUSK_TEST_CONNECTOR_HOSTS;
  if (!hosts) return false;
  try { return hosts.split(",").map((host) => host.trim()).includes(new URL(url).host); } catch { return false; }
}

export function addressHere(url: string): boolean {
  if (testReachable(url)) return false;
  let host: string;
  try { host = new URL(url).hostname.replace(/^\[|\]$/gu, ""); } catch { return true; }
  return (!host.includes(".") && !host.includes(":")) || LOCAL_NAME.test(host) || privateAddress(host);
}

export function launcherOf(command: string): string {
  return basename(command.replaceAll("\\", "/")).toLowerCase().replace(/\.(?:exe|cmd|bat|ps1)$/u, "");
}

/** A sign-in's tokens in a digest: the same tokens give the same digest, so a sign-in that refreshed meanwhile is seen. */
export function signInDigest(tokens: unknown): string {
  return createHash("sha256").update(canonicalJson(tokens ?? null)).digest("hex");
}
