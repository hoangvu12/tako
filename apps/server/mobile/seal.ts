import { createCipheriv, createPublicKey, diffieHellman, generateKeyPairSync, hkdfSync, randomBytes } from "node:crypto";

export const B64URL_KEY = /^[A-Za-z0-9_-]{43}$/;

/** HKDF salt and info of the seal on a push's preview line, which only the phone can open: X25519 between a one-time key
 * and the phone's push key, then AES-256-GCM. The sealed value is base64url of ephemeral public key (32) | iv (12) |
 * ciphertext | tag (16). */
export const PUSH_PREVIEW_SEAL = { salt: "tako-push-preview-v1", info: "seal" } as const;

/** `text` readable only with the private half of `key` (X25519, base64url). */
export function sealToPhone(key: string, text: string): string {
  const ephemeral = generateKeyPairSync("x25519");
  const shared = diffieHellman({ privateKey: ephemeral.privateKey, publicKey: createPublicKey({ key: { kty: "OKP", crv: "X25519", x: key }, format: "jwk" }) });
  const aesKey = Buffer.from(hkdfSync("sha256", shared, PUSH_PREVIEW_SEAL.salt, PUSH_PREVIEW_SEAL.info, 32));
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", aesKey, iv);
  const sealed = Buffer.concat([cipher.update(text, "utf8"), cipher.final(), cipher.getAuthTag()]);
  const pub = Buffer.from(ephemeral.publicKey.export({ format: "jwk" }).x!, "base64url");
  return Buffer.concat([pub, iv, sealed]).toString("base64url");
}
