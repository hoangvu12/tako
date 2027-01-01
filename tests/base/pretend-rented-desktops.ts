import { randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer as createProxy } from "node:http";
import { createServer, type Server } from "node:https";
import { connect, type AddressInfo, type Socket } from "node:net";
import { buffer } from "node:stream/consumers";
import { afterAll } from "vite-plus/test";
import { certificateForThisFile } from "./pretend-certificate.ts";
import { complain } from "./witness.ts";

const SERVICE = "api.e2b.app", DESKTOPS = "pretend-desktops.invalid";

export interface RentedDesktop { id: string; state: "running" | "paused"; sleepsByItself: boolean; labels: Record<string, string>; files: Map<string, string> }
interface Asked { metadata?: Record<string, string>; autoPause?: boolean }

export class PretendRentedDesktops {
  readonly key = `e2b_${randomBytes(20).toString("hex")}`;
  readonly #desktops = new Map<string, RentedDesktop>();

  get all(): RentedDesktop[] {
    return [...this.#desktops.values()];
  }

  async opens(): Promise<Record<string, string>> {
    const certificate = certificateForThisFile(`DNS:${SERVICE},DNS:*.${DESKTOPS}`), service = this.#service(certificate);
    service.listen(0, "127.0.0.1");
    await once(service, "listening");
    const proxy = createProxy((_, reply) => reply.writeHead(403).end()), lines = new Set<Socket>();
    proxy.on("connect", (request, line: Socket) => {
      const host = request.url!.split(":")[0]!;
      if (host !== SERVICE && !host.endsWith(DESKTOPS)) return void line.end("HTTP/1.1 403 Forbidden\r\n\r\n");
      const onward = connect((service.address() as AddressInfo).port, "127.0.0.1", () => {
        line.write("HTTP/1.1 200 OK\r\n\r\n");
        line.pipe(onward).pipe(line);
      });
      for (const one of [line, onward]) lines.add(one.on("error", () => { line.destroy(); onward.destroy(); }));
    });
    proxy.listen(0, "127.0.0.1");
    await once(proxy, "listening");
    afterAll(() => {
      for (const one of lines) one.destroy();
      proxy.close();
      service.close();
    });
    return { NODE_USE_ENV_PROXY: "1", HTTPS_PROXY: `http://127.0.0.1:${(proxy.address() as AddressInfo).port}`, NO_PROXY: "127.0.0.1,localhost", NODE_EXTRA_CA_CERTS: certificate.file };
  }

  #service({ cert, key }: { cert: string; key: string }): Server {
    return createServer({ cert, key }, (request, reply) => void (async () => {
      const url = new URL(request.url!, `https://${request.headers.host}`), body = await buffer(request);
      const says = (status: number, said?: unknown) => void reply.writeHead(status, { "content-type": "application/json" }).end(said === undefined ? undefined : JSON.stringify(said));
      if (url.hostname !== SERVICE) {
        this.#desktops.get(url.hostname.split(".")[0]!.replace(/^\d+-/, ""))!.files.set(url.searchParams.get("path")!, body.toString());
        return says(200, []);
      }
      if (request.headers["x-api-key"] !== this.key) return says(401, { message: "Invalid API key" });
      if (request.method === "GET") {
        const wanted = [...new URLSearchParams(url.searchParams.get("metadata") ?? "")];
        return says(200, this.all.filter(({ labels }) => wanted.every(([name, value]) => labels[name] === value)).map(({ id, state }) => ({ sandboxID: id, state })));
      }
      if (url.pathname === "/sandboxes") return says(201, this.#rents(JSON.parse(body.toString()) as Asked));
      const [, , id, does] = url.pathname.split("/"), desktop = this.#desktops.get(id!);
      if (!desktop) return says(404, { message: "no such desktop" });
      if (request.method === "DELETE") return says(204, void this.#desktops.delete(desktop.id));
      const was = desktop.state;
      desktop.state = does === "pause" ? "paused" : "running";
      if (does === "pause") return says(was === "paused" ? 409 : 204, was === "paused" ? { message: "already paused" } : undefined);
      return says(was === "paused" ? 201 : 200, this.#known(desktop));
    })().catch((error: Error) => complain(new Error(`the pretend desktop service refused: ${error.message}`))));
  }

  #rents({ metadata = {}, autoPause = false }: Asked): object {
    const desktop: RentedDesktop = { id: `i${randomUUID().replaceAll("-", "").slice(0, 19)}`, state: "running", sleepsByItself: autoPause, labels: metadata, files: new Map() };
    this.#desktops.set(desktop.id, desktop);
    return this.#known(desktop);
  }

  #known({ id }: RentedDesktop): object {
    return { sandboxID: id, domain: DESKTOPS, envdAccessToken: "let-me-in" };
  }
}
