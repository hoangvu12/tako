import { mkdirSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vite-plus/test";

import { DATA_DIR } from "../config.ts";
import { json, readBody } from "../harness/http.ts";
import { closeMessageDb, insertNotificationLog, markNotificationLogRead, recentNotificationLog } from "../message-db.ts";
import type { NotificationLogEntry } from "../../../packages/shared/notification.ts";
import { createNotificationRoutes } from "./notifications.ts";
import { dispatchRoutes } from "./table.ts";

const servers: Server[] = [];
afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => new Promise((done) => server.close(done))));
});

const sample: NotificationLogEntry = { id: "n1", at: 1, kind: "done", botId: "b1", botName: "Scout", threadId: "t1", title: "done", body: "", read: false };

async function serve(
  entries: NotificationLogEntry[] = [sample],
  broadcast: (payload: Record<string, unknown>) => void = () => {},
) {
  closeMessageDb();
  rmSync(DATA_DIR, { recursive: true, force: true });
  mkdirSync(DATA_DIR, { recursive: true });
  for (const entry of entries.toReversed()) insertNotificationLog(entry);
  markNotificationLogRead(entries.filter((entry) => entry.read).map((entry) => entry.id));
  const routes = [createNotificationRoutes(broadcast)];
  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    const handled = await dispatchRoutes(routes, {
      req, res, url, path: url.pathname, method: req.method ?? "GET",
      auth: { kind: "loopback", scopes: ["admin", "client"] }, json, readBody,
    });
    if (!handled) json(res, 404, { from: "inline routes" });
  });
  servers.push(server);
  await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return base;
}

const readIds = () => recentNotificationLog().filter((entry) => entry.read).map((entry) => entry.id).sort();

describe("notification routes", () => {
  it("lists the feed", async () => {
    const base = await serve();
    const res = await fetch(`${base}/api/notifications`);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ notifications: [sample] });
  });

  it("marks one entry read, and all entries read", async () => {
    const base = await serve([sample, { ...sample, id: "n2" }]);
    expect((await fetch(`${base}/api/notifications/n1/read`, { method: "POST" })).status).toBe(200);
    expect(readIds()).toEqual(["n1"]);
    expect((await fetch(`${base}/api/notifications/read-all`, { method: "POST" })).status).toBe(200);
    expect(readIds()).toEqual(["n1", "n2"]);
  });

  it("tells the person's other devices, one frame per conversation, and only about entries that were unread", async () => {
    const frames: Array<Record<string, unknown>> = [];
    const entries = [sample, { ...sample, id: "n2" }, { ...sample, id: "n3", threadId: "t2" }, { ...sample, id: "n4", read: true }];
    const base = await serve(entries, (payload) => frames.push(payload));
    await fetch(`${base}/api/notifications/n4/read`, { method: "POST" });
    expect(frames).toEqual([]);
    await fetch(`${base}/api/notifications/n3/read`, { method: "POST" });
    expect(frames).toEqual([{ kind: "notifications.read", threadId: "t2", ids: ["n3"] }]);
    frames.length = 0;
    const unreadAgain = await serve(entries, (payload) => frames.push(payload));
    await fetch(`${unreadAgain}/api/notifications/read-all`, { method: "POST" });
    expect(frames).toEqual([
      { kind: "notifications.read", threadId: "t1", ids: ["n1", "n2"] },
      { kind: "notifications.read", threadId: "t2", ids: ["n3"] },
    ]);
  });

  it("leaves other paths and methods to the next handler", async () => {
    const base = await serve();
    expect((await fetch(`${base}/api/notifications`, { method: "POST" })).status).toBe(404);
    expect((await fetch(`${base}/api/notifications/n1/read`)).status).toBe(404);
    expect((await fetch(`${base}/api/notifications/n1/other`, { method: "POST" })).status).toBe(404);
    expect(readIds()).toEqual([]);
  });
});
