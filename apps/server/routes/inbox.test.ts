import type { IncomingMessage, ServerResponse } from "node:http";
import { expect, it } from "vite-plus/test";

import type { InboxView } from "../../../packages/shared/inbox.ts";
import { requiredScope, type RequestAuth } from "../request-auth.ts";
import { createInboxRoutes } from "./inbox.ts";
import { PASS, type RouteContext } from "./table.ts";

const OWNER: RequestAuth = { kind: "loopback", scopes: ["admin", "client"] };

function setup() {
  const news = { id: "news-1", text: "The launch moved to Friday.", tab: "info", unread: true };
  const view = () => ({ rows: [news] }) as unknown as InboxView;
  const route = createInboxRoutes({
    view, count: () => (news.unread ? 1 : 0),
    markRead: (_auth, id) => { if (id !== news.id) return false; news.unread = false; return true; },
    markDone: (_auth, id) => { if (id === "ask-1") return "an ask"; if (id !== news.id) return "unknown"; news.tab = "done"; return "done"; },
  });
  return async (method: string, path: string) => {
    const sent: { status?: number; body?: any } = {};
    const out = await route({
      req: {} as IncomingMessage, res: {} as ServerResponse, url: new URL(path, "http://127.0.0.1"), path, method, auth: OWNER,
      readBody: (async () => ({})) as RouteContext["readBody"],
      json: ((_res: ServerResponse, status: number, body: unknown) => { sent.status = status; sent.body = structuredClone(body); }) as RouteContext["json"],
    });
    return { out, ...sent };
  };
}

it("lists, counts and marks the inbox's lines, which a client session may do", async () => {
  const call = setup();
  expect(await call("GET", "/api/inbox/count")).toMatchObject({ status: 200, body: { count: 1 } });
  expect(await call("GET", "/api/inbox")).toMatchObject({ status: 200, body: { rows: [{ text: "The launch moved to Friday.", tab: "info", unread: true }] } });
  expect(await call("POST", "/api/inbox/news-1/read")).toMatchObject({ status: 200, body: { rows: [{ unread: false, tab: "info" }] } });
  expect(await call("GET", "/api/inbox/count")).toMatchObject({ body: { count: 0 } });
  expect(await call("POST", "/api/inbox/news-1/done")).toMatchObject({ status: 200, body: { rows: [{ tab: "done" }] } });
  for (const [method, path] of [["GET", "/api/inbox"], ["GET", "/api/inbox/count"], ["POST", "/api/inbox/news-1/read"], ["POST", "/api/inbox/news-1/done"]] as const) {
    expect(requiredScope(method, path), `${method} ${path}`).toBe("client");
  }
});

it("refuses a line that isn't there, an open ask marked done, and other methods, and passes on other paths", async () => {
  const call = setup();
  for (const mark of ["read", "done"]) expect(await call("POST", `/api/inbox/gone/${mark}`), mark).toMatchObject({ status: 404 });
  expect(await call("POST", "/api/inbox/ask-1/done")).toMatchObject({ status: 409 });
  expect(await call("DELETE", "/api/inbox")).toMatchObject({ status: 405 });
  expect((await call("GET", "/api/needs-you")).out).toBe(PASS);
});
