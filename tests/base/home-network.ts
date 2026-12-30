import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { once } from "node:events";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll } from "vite-plus/test";

const PRETEND_TAILSCALE = fileURLToPath(new URL("./pretend-tailscale.mjs", import.meta.url));

export class HomeNetwork {
  readonly #folder = mkdtempSync(join(tmpdir(), "tako-network-"));
  readonly #computers: { ip: string; name: string; folder: string }[] = [];
  #port: Promise<number> | undefined;

  constructor() {
    copyFileSync(PRETEND_TAILSCALE, join(this.#folder, "tailscale.mjs"));
    afterAll(() => rmSync(this.#folder, { recursive: true, force: true }));
  }

  async connects(folder: string): Promise<Record<string, string>> {
    const place = this.#computers.length + 1;
    this.#computers.push({ ip: `127.0.0.${place + 1}`, name: `computer-${place}`, folder });
    writeFileSync(join(this.#folder, "computers.json"), JSON.stringify({ computers: this.#computers }));
    this.#port ??= this.#freePort();
    return { TAKO_TAILSCALE_CLI: join(this.#folder, "tailscale.mjs"), TAKO_LINK_PORT: String(await this.#port) };
  }

  async #freePort(): Promise<number> {
    const door = createServer().listen(0, "127.0.0.1");
    await once(door, "listening");
    const { port } = door.address() as { port: number };
    door.close();
    await once(door, "close");
    return port;
  }
}
