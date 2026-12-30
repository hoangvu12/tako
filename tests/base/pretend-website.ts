import { once } from "node:events";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { text } from "node:stream/consumers";
import { onTestFinished } from "vite-plus/test";
import { complain, onRedTell } from "./witness.ts";

export interface Visit { form: Readonly<Record<string, string>>; signedInAs: string | undefined }
type Shown = string | { goesTo: string; signsIn?: string };
export type Page = (visit: Visit) => Shown | Promise<Shown>;

const SIGNED_IN = "signed-in-as";

export class PretendWebsite {
  readonly got: { site: string; page: string; form: Record<string, string> }[] = [];
  readonly #name: string;
  readonly #pages: Readonly<Record<string, Page>>;
  readonly #server = createServer((request, reply) => void this.#answers(request, reply).catch((error: Error) => complain(new Error(`the pretend website "${this.#name}" refused: ${error.message}`))));

  constructor(name: string, pages: Readonly<Record<string, Page>>) {
    this.#name = name;
    this.#pages = pages;
    onRedTell(() => `The pretend website "${name}" got: ${JSON.stringify(this.got)}`);
  }

  async opens(): Promise<void> {
    this.#server.listen(0, "127.0.0.1");
    await once(this.#server, "listening");
    onTestFinished(() => {
      this.#server.closeAllConnections();
      this.#server.close();
    });
  }

  address(page: string, site = this.#name): string {
    return `http://${site}.localhost:${(this.#server.address() as AddressInfo).port}${page}`;
  }

  async #answers(request: IncomingMessage, reply: ServerResponse): Promise<void> {
    const { pathname, hostname } = new URL(request.url!, `http://${request.headers.host}`);
    const page = this.#pages[pathname];
    if (!page) return void reply.writeHead(404).end();
    const form = Object.fromEntries(new URLSearchParams(await text(request)));
    if (request.method === "POST") this.got.push({ site: hostname.replace(/\.localhost$/, ""), page: pathname, form });
    const signedInAs = new RegExp(`${SIGNED_IN}=([^;]+)`).exec(request.headers.cookie ?? "")?.[1];
    const shown = await page({ form, signedInAs });
    if (typeof shown === "string") return void reply.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(shown);
    reply.writeHead(303, { location: shown.goesTo, ...(shown.signsIn ? { "set-cookie": `${SIGNED_IN}=${shown.signsIn}; Path=/` } : {}) }).end();
  }
}
