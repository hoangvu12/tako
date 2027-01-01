import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { once } from "node:events";
import { request, type IncomingMessage } from "node:http";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { text } from "node:stream/consumers";
import { fileURLToPath } from "node:url";
import { afterAll } from "vite-plus/test";
import { Line } from "./line.ts";
import { PretendAi } from "./pretend-ai.ts";

const PRETEND_TAILSCALE = fileURLToPath(new URL("./pretend-tailscale.mjs", import.meta.url));
const THE_PERSON = 1, SOMEBODY_ELSE = 2;

interface Computer { ip: string; seenAs: string; name: string; owner: number; folder?: string }

export class HomeNetwork {
  readonly ai = new PretendAi();
  readonly line = new Line();
  readonly #folder = mkdtempSync(join(tmpdir(), "tako-network-"));
  readonly #computers: Computer[] = [];
  readonly #somebodyElses: Computer = { ip: "127.0.0.99", seenAs: "127.0.0.99", name: "somebody-elses", owner: SOMEBODY_ELSE };
  readonly #ais: string[] = [];
  #port: Promise<number> | undefined;

  constructor() {
    copyFileSync(PRETEND_TAILSCALE, join(this.#folder, "tailscale.mjs"));
    afterAll(() => {
      this.line.closes();
      rmSync(this.#folder, { recursive: true, force: true });
    });
  }

  async connects(folder: string, webAi: string): Promise<Record<string, string>> {
    const place = this.#computers.length + 1, ip = `127.0.0.${place + 1}`, seenAs = `127.0.1.${place + 1}`;
    this.#computers.push({ ip, seenAs, name: `computer-${place}`, owner: THE_PERSON, folder });
    writeFileSync(join(this.#folder, "computers.json"), JSON.stringify({ computers: [...this.#computers, this.#somebodyElses] }));
    this.#ais.push(new URL(webAi).host);
    this.#port ??= this.#freePort();
    await this.line.leads(seenAs, ip, await this.#port, (address) => this.#computers.find((one) => one.ip === address)!.seenAs);
    return { TAKO_TAILSCALE_CLI: join(this.#folder, "tailscale.mjs"), TAKO_LINK_PORT: String(await this.#port), TAKO_TEST_CONNECTOR_HOSTS: this.#ais.join(",") };
  }

  async isAskedForItsBots(asked: string, by: "the person's other computer" | "somebody else's computer"): Promise<{ status: number; said: string }> {
    const at = this.#computers.find(({ folder }) => folder === asked)!, other = this.#computers.find((one) => one !== at)!;
    const caller = by === "somebody else's computer" ? this.#somebodyElses : other;
    const headers = { "content-type": "application/json", "x-tako-device": "a-computer", "x-tako-method": "GET", "x-tako-path": "/api/bots?messages=0" };
    const call = request({ host: at.ip, port: await this.#port, localAddress: caller.seenAs, method: "POST", path: "/link/app-stream", headers }).end("{}");
    const [answer] = await once(call, "response") as [IncomingMessage];
    return { status: answer.statusCode!, said: await text(answer) };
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
