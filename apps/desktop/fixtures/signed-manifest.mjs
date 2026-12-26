import { createHash, createPublicKey, generateKeyPairSync, sign } from "node:crypto";

export const { privateKey } = generateKeyPairSync("ed25519");
export const keys = [{ kid: "test-desk", x: createPublicKey(privateKey).export({ format: "jwk" }).x }];
export const sha = (value) => createHash("sha256").update(value).digest("hex");

export function manifest(version, sums, key = privateKey) {
  const head = `r1.test-desk.${Buffer.from(JSON.stringify({ v: 1, kind: "desktop", name: "Tako", version, sha256: sha(sums), signedAt: 1 })).toString("base64url")}`;
  return { v: 1, version, sha256sums: sha(sums), signature: `${head}.${sign(null, Buffer.from(head), key).toString("base64url")}` };
}
