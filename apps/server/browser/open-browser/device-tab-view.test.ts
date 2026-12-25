import { createServer, get, type IncomingMessage, type OutgoingHttpHeaders, type RequestListener, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { text } from "node:stream/consumers";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import type { RawHandler } from "../../device-link/link.ts";
import { DeviceLinkError } from "../../device-link/route.ts";
import { json } from "../../harness/http.ts";
import { deviceTabView } from "./device-tab-view.ts";

type Deps = Parameters<typeof deviceTabView>[0];
type Watch = Deps["browser"]["watch"];
type Permits = Parameters<ReturnType<typeof deviceTabView>["watch"]>[3];

const NO_TAB = new DeviceLinkError(410, "No tab there.");
const TOO_MANY = new DeviceLinkError(429, "Too many views.");
const refusal = (message: string) => `event: error\ndata: ${JSON.stringify({ retryable: false, message })}\n\n`;

const servers: Server[] = [];
afterEach(() => {
  vi.useRealTimers();
  for (const server of servers.splice(0)) { server.closeAllConnections(); server.close(); }
});

async function serve(listener: RequestListener): Promise<number> {
  const server = createServer(listener);
  servers.push(server);
  await new Promise<void>((listening) => server.listen(0, "127.0.0.1", listening));
  return (server.address() as AddressInfo).port;
}
const ask = (port: number, headers: OutgoingHttpHeaders = {}) =>
  new Promise<IncomingMessage>((resolve, reject) => { get({ host: "127.0.0.1", port, headers }, resolve).on("error", reject); });

/** The view at home of a tab on that computer, with plain HTTP as the link between the two. */
async function viewOf(computer: "desk" | "home", watch: Watch, permits: Partial<Permits> = {}) {
  const browser: Deps["browser"] = { watch, act: async () => null, close: async () => false };
  const device = (id: string, own: object) => ({ id, call: async () => ({}), handle() {}, ...own }) as unknown as Deps["link"];
  let answer!: RawHandler;
  deviceTabView({ browser, link: device("desk", { handleRawRequest: (_name: string, handler: RawHandler) => { answer = handler; } }) });
  const desk = await serve((req, res) => answer(req, res, { id: "home", address: "", ownAddress: "" }));
  const home = deviceTabView({ browser, link: device("home", { handleRawRequest() {}, rawRequest: (_id: string, _name: string, { headers }: { headers: OutgoingHttpHeaders }) => ask(desk, headers) }) });
  const about = { chat: "chat", owner: "ada", person: "ada", resume: null, together: true };
  const port = await serve((_req, res) => {
    home.watch(computer, about, res, { allowed: () => true, tabGone: () => true, ...permits })
      .catch(({ status, message }: DeviceLinkError) => json(res, status, { error: message }));
  });
  return () => ask(port);
}

describe.each(["desk", "home"] as const)("a view of the bot's tab on %s", (computer) => {
  it.each([NO_TAB, TOO_MANY])("that can't open says so once, with the reason: $message", async (error) => {
    const view = await viewOf(computer, async () => { throw error; });
    const answer = await view();
    expect([answer.statusCode, await text(answer)]).toEqual([200, refusal(error.message)]);
  });

  it("that comes before the bot's tab may be asked for again", async () => {
    const view = await viewOf(computer, async () => { throw NO_TAB; }, { tabGone: () => false });
    const answer = await view();
    expect([answer.statusCode, JSON.parse(await text(answer))]).toEqual([410, { error: "No tab there." }]);
  });

  it("ends when the person no longer lets the bot use that computer, and none opens after", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    let allowed = true, opened = 0;
    const view = await viewOf(computer, async (_chat, _view, res) => {
      opened += 1;
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.write("event: frame\ndata: {}\n\n");
    }, { allowed: () => allowed });
    const open = await view();
    const ended = new Promise((resolve) => { open.on("error", () => {}).on("close", resolve).resume(); });
    allowed = false;
    vi.advanceTimersByTime(10_000);
    await ended;
    expect(await text(await view())).toContain('"retryable":false');
    expect(opened).toBe(1);
  });
});
