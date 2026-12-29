import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vite-plus/test";

import { json, readBody } from "../harness/http.ts";
import type { RequestAuth } from "../request-auth.ts";
import { createBrowserViewerRoutes, type BrowserViewerRouteDeps } from "./browser-viewers.ts";
import { dispatchRoutes } from "./table.ts";

const LOOPBACK: RequestAuth = { kind: "loopback", scopes: ["admin", "client"] } as RequestAuth;

interface Fixture {
  origin: string;
  resumes: Array<string | null | undefined>;
  people: Array<string | undefined>;
  sizes: Array<{ width: number; height: number } | null | undefined>;
}

const servers: Server[] = [];
afterEach(async () => {
  for (const server of servers.splice(0)) await new Promise<void>((resolve) => { server.close(() => resolve()); server.closeAllConnections(); });
});

async function serve({ close, recent, browser }: Partial<Pick<BrowserViewerRouteDeps, "close" | "recent" | "browser">> = {}): Promise<Fixture> {
  const fixture: Fixture = { origin: "", resumes: [], people: [], sizes: [] };
  const route = createBrowserViewerRoutes({
    person: (auth) => (auth.kind === "session" ? `person-of-${auth.session.id}` : "local-owner"),
    viewers: {
      open: async (options) => {
        fixture.resumes.push(options.resume);
        fixture.people.push(options.person);
        fixture.sizes.push(options.size);
        options.res.writeHead(204).end();
      },
      action: async () => ({ ok: true }),
    },
    browser: browser ?? (async (botId) => (botId === "pepper" ? { botId, session: "bot-pepper", spec: { command: "agent-browser", args: [], env: {} } } : { status: 404, error: "no such bot" })),
    current: () => true,
    ...(close ? { close } : {}), ...(recent ? { recent } : {}),
  });
  const server = createServer(async (req: IncomingMessage, res: ServerResponse) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    if (!await dispatchRoutes([route], { req, res, url, path: url.pathname, method: req.method ?? "GET", auth: LOOPBACK, json, readBody })) json(res, 404, { error: "no route" });
  });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  fixture.origin = `127.0.0.1:${(server.address() as AddressInfo).port}`;
  return fixture;
}

describe("the live view", () => {
  it("passes on the view a reconnecting panel had, and the person watching, whose hold every view of theirs shares", async () => {
    const fixture = await serve();
    expect((await fetch(`http://${fixture.origin}/api/bots/pepper/browser/live?resume=old-viewer`)).status).toBe(204);
    expect((await fetch(`http://${fixture.origin}/api/bots/pepper/browser/live`)).status).toBe(204);
    expect(fixture.resumes).toEqual(["old-viewer", null]);
    expect(fixture.people).toEqual(["local-owner", "local-owner"]);
  });

  it("opens the view at the panel's size, and leaves a collapsed or missing one to the page", async () => {
    const fixture = await serve();
    for (const query of ["?width=365&height=686", "?width=365&height=40", "", "?width=wide&height=686"]) {
      expect((await fetch(`http://${fixture.origin}/api/bots/pepper/browser/live${query}`)).status).toBe(204);
    }
    expect(fixture.sizes).toEqual([{ width: 365, height: 686 }, null, null, null]);
  });
});

describe("the bot's browser on another computer", () => {
  it("is asked for the chat that is open, since each chat can work on another computer", async () => {
    const { origin } = await serve({ browser: async (botId, threadId) => threadId === "t1" ? { status: 503, error: "Its computer doesn't answer." } : { botId, session: "bot-pepper", spec: { command: "agent-browser", args: [], env: {} } } });
    const status = async (threadId: string) => (await fetch(`http://${origin}/api/bots/pepper/browser/live?threadId=${threadId}`)).status;
    expect([await status("t1"), await status("t2")]).toEqual([503, 204]);
  });

  it("tells one that can't be reached from one that is closed", async () => {
    const recent = async (botId: string) => ({ open: false, closed: null, unreachable: botId === "pepper" });
    const { origin } = await serve({ recent });
    const read = async (botId: string) => (await fetch(`http://${origin}/api/bots/${botId}/browser/recent?threadId=t1`)).json();
    expect(await read("pepper")).toEqual({ open: false, closed: null, unreachable: true });
    expect(await read("basil")).toEqual({ open: false, closed: null });
  });
});

describe("closing the browser from the Computer tab", () => {
  it("closes the bot's browser, on a POST only", async () => {
    const closed: string[] = [];
    const fixture = await serve({
      close: async (botId) => { closed.push(botId); return botId === "pepper" ? { closed: true } : { status: 404, error: "no such bot" }; },
    });
    const post = (path: string) => fetch(`http://${fixture.origin}${path}`, { method: "POST" });
    const answer = await post("/api/bots/pepper/browser/close");
    expect(answer.status).toBe(200);
    expect(await answer.json()).toEqual({ closed: true });
    expect(closed).toEqual(["pepper"]);
    expect((await fetch(`http://${fixture.origin}/api/bots/pepper/browser/close`)).status).toBe(405);
    expect((await post("/api/bots/basil/browser/close")).status).toBe(404);
    expect(closed).toHaveLength(2);
  });
});
