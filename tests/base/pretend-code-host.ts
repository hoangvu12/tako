import { once } from "node:events";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { onTestFinished } from "vite-plus/test";
import { GitFolder } from "./git-folder.ts";

export class PretendCodeHost {
  readonly #folder = mkdtempSync(join(tmpdir(), "pretend-code-host-"));
  readonly #repository: string;
  timesFetched = 0;
  readonly #server = createServer((request, reply) => {
    const { pathname } = new URL(request.url!, "http://127.0.0.1");
    const file = pathname.slice(`/ada/${this.#repository}.git/`.length);
    if (file === "info/refs") this.timesFetched += 1;
    try {
      reply.end(readFileSync(join(this.#folder, this.#repository, ".git", file)));
    } catch {
      reply.writeHead(404).end();
    }
  });

  constructor(repository: string) {
    this.#repository = repository;
  }

  async opens(): Promise<string> {
    GitFolder.withAReadme(join(this.#folder, this.#repository)).git("update-server-info");
    this.#server.listen(0, "127.0.0.1");
    await once(this.#server, "listening");
    onTestFinished(() => {
      this.#server.closeAllConnections();
      this.#server.close();
      rmSync(this.#folder, { recursive: true, force: true });
    });
    return `http://127.0.0.1:${(this.#server.address() as AddressInfo).port}/ada/${this.#repository}.git`;
  }
}
