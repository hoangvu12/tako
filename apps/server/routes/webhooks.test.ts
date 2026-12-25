import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vite-plus/test";

import { json, readBody } from "../harness/http.ts";
import { requiredScope } from "../request-auth.ts";
import { WebhookManager } from "../webhooks.ts";
import { dispatchRoutes } from "./table.ts";
import { createWebhookRoutes } from "./webhooks.ts";

const servers: Server[] = [];
const folders: string[] = [];
afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => new Promise((done) => server.close(done))));
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
});

function folder(): string {
  const made = mkdtempSync(join(tmpdir(), "tako-webhook-routes-"));
  folders.push(made);
  return made;
}
type Routines = Record<string, { botId: string }>;
const manager = (file: string, routines: Routines = {}) => new WebhookManager({ file, botState: () => "ready", enqueue: () => ({ id: "run-1" }),
  routinePrompt: (id) => routines[id] ? { name: id, prompt: "Check it" } : null });

async function serve(file = join(folder(), "webhooks.json"), routines: Routines = {}) {
  const webhooks = manager(file, routines);
  const routes = [createWebhookRoutes({ webhooks, ingress: () => ({ available: true, baseUrl: "http://127.0.0.1:8800" }) })];
  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    try {
      const handled = await dispatchRoutes(routes, { req, res, url, path: url.pathname, method: req.method ?? "GET", auth: { kind: "loopback", scopes: ["admin", "client"] }, json, readBody });
      if (!handled) json(res, 404, { from: "inline routes" });
    } catch (error) {
      json(res, (error as { status?: number }).status ?? 500, { error: error instanceof Error ? error.message : String(error) });
    }
  });
  servers.push(server);
  await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const call = async (method: string, path: string, body?: unknown) => {
    const response = await fetch(base + path, { method, headers: { "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: response.status, body: await response.json() as any };
  };
  return { webhooks, file, call };
}

describe("a webhook's address for the person", () => {
  it("is an admin route that reads the kept address without replacing it, so a setup the bot made keeps working", async () => {
    expect(requiredScope("GET", "/api/webhooks/hook-1/address")).toBe("admin");
    const { webhooks, call } = await serve();
    const created = webhooks.create({ name: "Watcher", prompt: "Summarize it", botId: "bot-a" });
    const read = await call("GET", `/api/webhooks/${created.webhook.id}/address`);
    expect(read).toMatchObject({ status: 200, body: { credential: { url: `http://127.0.0.1:8800/hooks/${created.webhook.endpointId}/${created.secret}`, secret: created.secret } } });
    expect(read.body.webhook).not.toHaveProperty("sealedSecret");
    expect(webhooks.authorize(created.webhook.endpointId, created.secret)).toBe(true);
    // Replace address is the only way to a new one.
    const rotated = await call("POST", `/api/webhooks/${created.webhook.id}/rotate`);
    expect((await call("GET", `/api/webhooks/${created.webhook.id}/address`)).body.credential.secret).toBe(rotated.body.credential.secret);
    expect(webhooks.authorize(created.webhook.endpointId, created.secret)).toBe(false);
  });

  it("never mints an address from before addresses were kept", async () => {
    const file = join(folder(), "webhooks.json");
    const old = manager(file).create({ name: "Old", prompt: "", botId: "bot-a" });
    const disk = JSON.parse(readFileSync(file, "utf8"));
    delete disk.webhooks[0].sealedSecret;
    writeFileSync(file, JSON.stringify(disk));
    const legacy = await serve(file);
    expect(await legacy.call("GET", `/api/webhooks/${old.webhook.id}/address`)).toEqual({ status: 404, body: { error: "this address was made before addresses were kept", kept: false } });
    // The address a person copied before still works: reading never replaced it.
    expect(legacy.webhooks.authorize(old.webhook.endpointId, old.secret)).toBe(true);
    expect(legacy.webhooks.currentSecret(old.webhook.id, false)?.secret).toBeNull();
  });

  it("makes a webhook that runs a routine, and refuses one for a routine that does not exist", async () => {
    const { webhooks, call } = await serve(undefined, { "routine-mine": { botId: "bot-a" } });
    expect((await call("POST", "/api/webhooks", { name: "Nowhere", prompt: "", botId: "bot-a", routineId: "routine-missing" })).status).toBe(404);
    expect(webhooks.list()).toEqual([]);

    const made = await call("POST", "/api/webhooks", { name: "Mine", prompt: "", botId: "bot-a", routineId: "routine-mine" });
    expect(made.status).toBe(201);
    expect(made.body.webhook).toMatchObject({ routineId: "routine-mine", botId: "bot-a" });
  });

  it("never lets an edit point a webhook at a routine", async () => {
    const { webhooks, call } = await serve(undefined, { "routine-b": { botId: "bot-b" } });
    const mine = webhooks.create({ name: "Mine", prompt: "", botId: "bot-a" });
    await call("PATCH", `/api/webhooks/${mine.webhook.id}`, { name: "Renamed", routineId: "routine-b" });
    expect(webhooks.list().find((hook) => hook.id === mine.webhook.id)?.routineId).toBeUndefined();
    expect(webhooks.forRoutine("routine-b")).toBeNull();
  });
});
