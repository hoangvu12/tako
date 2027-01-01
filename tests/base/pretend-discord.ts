import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { text } from "node:stream/consumers";
import { afterAll } from "vite-plus/test";
import { WebSocketServer, type WebSocket } from "ws";
import { comesTrue } from "./time-left.ts";
import { onRedTell } from "./witness.ts";

const SAYS_HELLO = 10, IS_ALIVE = 1, HEARD_IT = 11, SIGNS_IN = 2, HAS_NEWS = 0;
const ITSELF = { id: "900000000000000001", username: "pretend", bot: true }, ITS_PERSON = { id: "111111111111111111", username: "ada", bot: false }, THEIR_CHAT = "301";

export class PretendDiscord {
  readonly key = `${"M".repeat(26)}.Gabcde.${"z".repeat(38)}`;
  readonly written: string[] = [];
  readonly #lines = new Set<WebSocket>();
  #lastId = 1000;
  readonly #server = createServer((request, reply) => void (async () => {
    const path = request.url!.replace(/^\/api\/v10/, ""), body = await text(request);
    const says = (status: number, value?: unknown) => { reply.writeHead(status, { "content-type": "application/json" }).end(value && JSON.stringify(value)); };
    if (path === "/gateway/bot") return says(200, { url: `ws://${this.#host}/gateway` });
    if (path.startsWith("/users/@me")) return says(200, path === "/users/@me" ? ITSELF : { id: THEIR_CHAT, type: 1 });
    if (path === "/oauth2/applications/@me") return says(200, { id: ITSELF.id });
    if (path !== `/channels/${THEIR_CHAT}/messages`) return says(204);
    this.written.push((JSON.parse(body) as { content: string }).content);
    says(200, { id: String(++this.#lastId) });
  })());

  constructor() {
    onRedTell(() => `The pretend Discord got: ${JSON.stringify(this.written)}`);
    new WebSocketServer({ server: this.#server, path: "/gateway" }).on("connection", (line) => {
      line.send(JSON.stringify({ op: SAYS_HELLO, d: { heartbeat_interval: 30_000 } }));
      line.on("message", (said: Buffer) => {
        const { op } = JSON.parse(said.toString()) as { op: number };
        if (op === IS_ALIVE) line.send(JSON.stringify({ op: HEARD_IT }));
        if (op !== SIGNS_IN) return;
        this.#lines.add(line);
        line.on("close", () => this.#lines.delete(line));
        this.#tells(line, "READY", { session_id: "one", resume_gateway_url: `ws://${this.#host}/gateway`, user: ITSELF });
      });
    });
    afterAll(() => {
      for (const line of this.#lines) line.terminate();
      this.#server.closeAllConnections();
      this.#server.close();
    });
  }

  async opens(): Promise<Record<string, string>> {
    this.#server.listen(0, "127.0.0.1");
    await once(this.#server, "listening");
    return { TAKO_DISCORD_API_URL: `http://${this.#host}` };
  }

  async writes(content: string): Promise<void> {
    await comesTrue("Tako listens to Discord", () => this.#lines.size > 0);
    const message = { id: String(++this.#lastId), type: 0, channel_id: THEIR_CHAT, author: ITS_PERSON, content, mentions: [], attachments: [] };
    for (const line of this.#lines) this.#tells(line, "MESSAGE_CREATE", message);
  }

  async shows(words: string): Promise<void> {
    await comesTrue(`Discord shows "${words}"`, () => this.written.some((one) => one.includes(words)));
  }

  get #host(): string {
    return `127.0.0.1:${(this.#server.address() as AddressInfo).port}`;
  }

  #tells(line: WebSocket, what: string, about: object): void {
    line.send(JSON.stringify({ op: HAS_NEWS, s: ++this.#lastId, t: what, d: about }));
  }
}
