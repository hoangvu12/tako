import { createDecipheriv, createPublicKey, diffieHellman, generateKeyPairSync, hkdfSync, type KeyObject } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { json, text } from "node:stream/consumers";
import { afterAll } from "vite-plus/test";

interface Push { token: string; data: { kind: string; threadId: string; id: string; ids?: string; sealed?: string } }
interface Alert { id: string; threadId: string; words: string }

const X25519 = { kty: "OKP", crv: "X25519" }, KEY_BYTES = 32, IV_BYTES = 12, TAG_BYTES = 16;

export class PretendPhone {
  readonly token: string;
  readonly rang: string[] = [];
  shows: Alert[] = [];
  readonly #key: KeyObject;
  readonly previewKey: string;

  constructor(token: string) {
    this.token = token;
    const { publicKey, privateKey } = generateKeyPairSync("x25519");
    this.#key = privateKey;
    this.previewKey = publicKey.export({ format: "jwk" }).x!;
  }

  gets({ kind, id, ids, threadId, sealed }: Push["data"]): void {
    if (kind === "read") {
      const read = new Set(ids?.split(","));
      this.shows = this.shows.filter((alert) => !read.has(alert.id));
      return;
    }
    const words = this.#opens(sealed!);
    this.rang.push(words);
    this.shows.push({ id, threadId, words });
  }

  #opens(sealed: string): string {
    const bytes = Buffer.from(sealed, "base64url"), afterKey = KEY_BYTES + IV_BYTES;
    const publicKey = createPublicKey({ key: { ...X25519, x: bytes.subarray(0, KEY_BYTES).toString("base64url") }, format: "jwk" });
    const key = Buffer.from(hkdfSync("sha256", diffieHellman({ privateKey: this.#key, publicKey }), "tako-push-preview-v1", "seal", 32));
    const decipher = createDecipheriv("aes-256-gcm", key, bytes.subarray(KEY_BYTES, afterKey)).setAuthTag(bytes.subarray(-TAG_BYTES));
    return decipher.update(bytes.subarray(afterKey, -TAG_BYTES), undefined, "utf8") + decipher.final("utf8");
  }
}

export class PretendPhones {
  readonly #phones: PretendPhone[] = [];
  readonly #folder = mkdtempSync(join(tmpdir(), "tako-phones-"));
  everythingSent = "";
  readonly #server = createServer((request, reply) => void (async () => {
    reply.setHeader("content-type", "application/json");
    if (request.url === "/token") {
      await text(request);
      return void reply.end(JSON.stringify({ access_token: "pretend-access", expires_in: 3600 }));
    }
    const { message } = await json(request) as { message: Push };
    this.everythingSent += JSON.stringify(message);
    this.#phones.find(({ token }) => token === message.token)!.gets(message.data);
    reply.end("{}");
  })());

  constructor() {
    afterAll(() => {
      this.#server.close();
      rmSync(this.#folder, { recursive: true, force: true });
    });
  }

  async opens(): Promise<Record<string, string>> {
    await new Promise<void>((resolve) => this.#server.listen(0, "127.0.0.1", resolve));
    const address = `http://127.0.0.1:${(this.#server.address() as AddressInfo).port}`, account = join(this.#folder, "account.json");
    const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048, privateKeyEncoding: { type: "pkcs8", format: "pem" }, publicKeyEncoding: { type: "spki", format: "pem" } });
    writeFileSync(account, JSON.stringify({ project_id: "pretend", client_email: "phones@pretend.example", token_uri: `${address}/token`, private_key: privateKey }));
    return { TAKO_FCM_SERVICE_ACCOUNT_FILE: account, TAKO_FCM_HOST: address };
  }

  newPhone(): PretendPhone {
    const phone = new PretendPhone(`pretend-phone-${this.#phones.length + 1}`);
    this.#phones.push(phone);
    return phone;
  }
}
