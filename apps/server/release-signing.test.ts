import { createPublicKey, generateKeyPairSync } from "node:crypto";
import { describe, expect, it } from "vite-plus/test";
import { signRelease, verifyRelease, type ReleaseKey } from "./release-signing.ts";

function releaseKey(kid = "rel-test"): { signing: string; key: ReleaseKey } {
  const { privateKey } = generateKeyPairSync("ed25519");
  return { signing: `${kid}:${privateKey.export({ format: "der", type: "pkcs8" }).toString("base64url")}`, key: { kid, x: String(createPublicKey(privateKey).export({ format: "jwk" }).x) } };
}

describe("signed releases", () => {
  it("signs and verifies a package by its sha256 and kind, and refuses another artifact or key", () => {
    const { signing, key } = releaseKey(), other = releaseKey("rel-other");
    const sha256 = "c".repeat(64);
    const signature = signRelease({ kind: "vps-package", name: "duskbot", version: "0.1.150", sha256, signedAt: 1 }, signing);
    expect(verifyRelease(signature, { kind: "vps-package", sha256 }, [key]).version).toBe("0.1.150");
    expect(() => verifyRelease(signature, { kind: "vps-package", sha256: "d".repeat(64) }, [key])).toThrow("another artifact");
    expect(() => verifyRelease(signature, { kind: "desktop" }, [key])).toThrow("another artifact");
    expect(() => verifyRelease(signature, { kind: "vps-package", sha256 }, [other.key])).toThrow("unknown key");
  });
});
