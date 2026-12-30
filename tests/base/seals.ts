import { Aes256Gcm, CipherSuite, DhkemP256HkdfSha256, HkdfSha256 } from "@hpke/core";

export interface SealKey { keyId: string; x: string; y: string }
export interface Sealed { keyId: string; encapsulatedKey: string; ciphertext: string }
export interface SecretCard { botId: string; threadId: string; messageId: string; requestKey: string; remember: boolean }

const bytes = (words: string) => new TextEncoder().encode(words);
const written = (sealed: ArrayBuffer) => Buffer.from(sealed).toString("base64url");

async function seals({ keyId, x, y }: SealKey, info: string, boundTo: string, secret: string): Promise<Sealed> {
  const suite = new CipherSuite({ kem: new DhkemP256HkdfSha256(), kdf: new HkdfSha256(), aead: new Aes256Gcm() });
  const recipientPublicKey = await suite.kem.importKey("jwk", { kty: "EC", crv: "P-256", x, y, ext: true, key_ops: [] }, true);
  const { enc, ct } = await suite.seal({ recipientPublicKey, info: bytes(info) }, bytes(secret), bytes(boundTo));
  return { keyId, encapsulatedKey: written(enc), ciphertext: written(ct) };
}

export const sealsValues = (key: SealKey, purpose: string, target: string[], values: Record<string, string>): Promise<Sealed> =>
  seals(key, "Tako sealed value v1", JSON.stringify(["tako-sealed-value-v1", key.keyId, purpose, target]), JSON.stringify({ values }));

export const sealsForCard = (key: SealKey, { botId, threadId, messageId, requestKey, remember }: SecretCard, secret: string): Promise<Sealed> =>
  seals(key, "Tako card secret v1", ["tako-card-secret-v1", key.keyId, botId, threadId, messageId, requestKey, remember ? "save" : "once"].join("\n"), secret);
