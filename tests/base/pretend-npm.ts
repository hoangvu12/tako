import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll } from "vite-plus/test";
import { npmGoesInto } from "./installed-tako.ts";
import type { PretendProgramAi } from "./pretend-program-ai.ts";
import { complain } from "./witness.ts";

type Goes = "through" | "half way, then the line breaks";

const PACKAGE = "@anthropic-ai/claude-code";
const FILLING = 200_000;

export class PretendNpm {
  readonly #folder = mkdtempSync(join(tmpdir(), "tako-pretend-npm-"));
  readonly #versions = new Map<string, Buffer>();
  readonly #server = createServer((request, reply) => {
    try {
      this.#answers(decodeURIComponent(request.url!), reply);
    } catch (error) {
      reply.writeHead(404).end("{}");
      complain(error as Error);
    }
  });
  brokenOff = 0;
  #program!: PretendProgramAi;
  #download: Goes = "through";

  async opens(programs: string, program: PretendProgramAi): Promise<Record<string, string>> {
    this.#program = program;
    npmGoesInto(programs);
    this.#server.listen(0, "127.0.0.1");
    await once(this.#server, "listening");
    return { NPM_CONFIG_REGISTRY: this.#address, NPM_CONFIG_FETCH_RETRIES: "0" };
  }

  offersClaude(version: string, download: Goes = "through"): void {
    const folder = join(this.#folder, version, "package"), file = join(this.#folder, `${version}.tgz`);
    mkdirSync(folder, { recursive: true });
    this.#program.isCopiedTo(folder, version);
    writeFileSync(join(folder, "package.json"), JSON.stringify({ name: PACKAGE, version, bin: { claude: "claude" } }));
    writeFileSync(join(folder, "filling"), createHash("shake256", { outputLength: FILLING }).update(version).digest());
    execFileSync("tar", ["-czf", file, "-C", join(this.#folder, version), "package"]);
    this.#versions.set(version, readFileSync(file));
    this.#download = download;
  }

  closes(): void {
    this.#server.closeAllConnections();
    this.#server.close();
    rmSync(this.#folder, { recursive: true, force: true });
  }

  get #address(): string {
    return `http://127.0.0.1:${(this.#server.address() as AddressInfo).port}/`;
  }

  #answers(asked: string, reply: ServerResponse): void {
    const download = /^\/claude-(.+)\.tgz$/.exec(asked)?.[1];
    if (download) this.#sends(this.#versions.get(download)!, reply);
    else if (asked === `/${PACKAGE}`) reply.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(this.#list()));
    else throw new Error(`the pretend npm does not know ${asked}`);
  }

  #sends(file: Buffer, reply: ServerResponse): void {
    reply.writeHead(200, { "content-type": "application/octet-stream", "content-length": file.length });
    if (this.#download === "through") reply.end(file);
    else {
      this.brokenOff += 1;
      reply.write(file.subarray(0, file.length / 2), () => reply.destroy());
    }
  }

  #list(): object {
    const versions = [...this.#versions].map(([version, file]) => [version, {
      name: PACKAGE, version, bin: { claude: "claude" },
      dist: { tarball: `${this.#address}claude-${version}.tgz`, integrity: `sha512-${createHash("sha512").update(file).digest("base64")}` },
    }]);
    return { name: PACKAGE, "dist-tags": { latest: [...this.#versions.keys()].at(-1) }, versions: Object.fromEntries(versions) };
  }
}

export function pretendNpmForThisFile(): PretendNpm {
  const npm = new PretendNpm();
  afterAll(() => npm.closes());
  return npm;
}
