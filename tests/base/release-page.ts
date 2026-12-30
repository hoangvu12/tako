import { execFileSync } from "node:child_process";
import { createHash, generateKeyPairSync, sign, type KeyObject } from "node:crypto";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll } from "vite-plus/test";
import { withinTimeLeft } from "./time-left.ts";
import { onRedTell } from "./witness.ts";

interface Offer {
  starts?: boolean;
  signedBy?: "the release key" | "somebody else";
  isChangedAfterSigning?: boolean;
}

const KEY_NAME = "pretend";
const sha256 = (bytes: Buffer | string) => createHash("sha256").update(bytes).digest("hex");

const programOf = (version: string, starts: boolean, page: string) => `
import { createServer } from "node:http";
await fetch("${page}/started/${version}");
if (!${starts}) process.exit(1);
createServer((_, reply) => reply.end(JSON.stringify({ app: "tako", pid: process.pid }))).listen(Number(process.env.TAKO_PORT), "127.0.0.1");
process.on("SIGTERM", () => process.exit());
`;

export class PretendReleasePage {
  readonly started: string[] = [];
  readonly downloaded: string[] = [];
  looks = 0;
  readonly #folder = mkdtempSync(join(tmpdir(), "tako-pretend-releases-"));
  readonly #releaseKey = generateKeyPairSync("ed25519");
  readonly #anotherKey = generateKeyPairSync("ed25519");
  readonly #files = new Map<string, Buffer | string>();
  readonly #news = new Map<string, PromiseWithResolvers<void>>();
  readonly #server = createServer(({ url = "" }, reply) => {
    const [, version] = /^\/started\/(.+)/.exec(url) ?? [], [, packed] = /\/tako-(.+)\.tgz$/.exec(url) ?? [];
    const file = this.#files.get(url);
    if (url === "/feed/latest.json") this.looks += 1;
    if (packed) this.downloaded.push(packed);
    if (version) {
      this.started.push(version);
      this.#startOf(version).resolve();
    }
    reply.writeHead(file || version ? 200 : 404).end(file);
  });

  constructor() {
    onRedTell(() => `The pretend release page was looked at ${this.looks} times; downloaded: ${this.downloaded.join(", ")}; started: ${this.started.join(", ")}`);
    afterAll(() => {
      this.#server.closeAllConnections();
      this.#server.close();
      rmSync(this.#folder, { recursive: true, force: true });
    });
  }

  async opens(): Promise<Record<string, string>> {
    this.#server.listen(0, "127.0.0.1");
    await once(this.#server, "listening");
    return { TAKO_RELEASE_FEED: this.#address, TAKO_RELEASE_PUBLIC_KEYS: `${KEY_NAME}:${this.#releaseKey.publicKey.export({ format: "jwk" }).x}` };
  }

  offers(version: string, { starts = true, signedBy = "the release key", isChangedAfterSigning = false }: Offer = {}): void {
    const name = `tako-${version}.tgz`, signed = this.#packs(version, starts), sums = `${sha256(signed)}  ${name}\n`;
    this.#files.set("/feed/latest.json", JSON.stringify({ v: 1, version, signature: this.#signs(version, sums, signedBy === "the release key" ? this.#releaseKey.privateKey : this.#anotherKey.privateKey) }));
    this.#files.set(`/v${version}/SHA256SUMS`, sums);
    this.#files.set(`/v${version}/${name}`, isChangedAfterSigning ? this.#packs(version, starts, "changed") : signed);
  }

  async seesTheStartOf(version: string): Promise<void> {
    await withinTimeLeft(`version ${version} starts`, this.#startOf(version).promise);
  }

  #startOf(version: string): PromiseWithResolvers<void> {
    const start = this.#news.get(version) ?? Promise.withResolvers<void>();
    this.#news.set(version, start);
    return start;
  }

  get #address(): string {
    return `http://127.0.0.1:${(this.#server.address() as AddressInfo).port}`;
  }

  #signs(version: string, sums: string, key: KeyObject): string {
    const manifest = { v: 1, kind: "desktop", name: "Tako", version, sha256: sha256(sums), signedAt: Date.now() };
    const head = `r1.${KEY_NAME}.${Buffer.from(JSON.stringify(manifest)).toString("base64url")}`;
    return `${head}.${sign(null, Buffer.from(head), key).toString("base64url")}`;
  }

  #packs(version: string, starts: boolean, words = ""): Buffer {
    const folder = mkdtempSync(join(this.#folder, "package-"));
    const files = {
      "package.json": JSON.stringify({ name: "tako", version, type: "module", bin: { tako: "cli.js" }, description: words }),
      "cli.js": `console.log("${version}");\n`,
      "dist-server/index.js": programOf(version, starts, this.#address),
    };
    for (const [name, text] of Object.entries(files)) {
      const file = join(folder, "package", name);
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, text);
    }
    execFileSync("tar", ["-czf", "package.tgz", "package"], { cwd: folder });
    return readFileSync(join(folder, "package.tgz"));
  }
}
