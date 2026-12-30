import { createHmac } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";

import { listenWebhookIngress, webhookCredential, type WebhookIngress } from "./webhook-ingress.ts";
import { WebhookManager } from "./webhooks.ts";

const body = Buffer.from(JSON.stringify({ action: "opened", note: "café" }));
const hex = (key: string | Buffer, data: string | Buffer) => createHmac("sha256", key).update(data).digest("hex");

describe("a webhook that requires a signature", () => {
  let dir: string;
  let ingress: WebhookIngress;
  let manager: WebhookManager;
  const queued: unknown[] = [];
  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), "tako-webhook-signing-"));
    manager = new WebhookManager({ file: join(dir, "webhooks.json"), botState: () => "ready", enqueue: (input) => { queued.push(input); return { id: `run-${queued.length}` }; } });
    ingress = await listenWebhookIngress(manager, { port: 0 });
  });
  afterAll(async () => {
    await new Promise<void>((resolve) => ingress.server.close(() => resolve()));
    rmSync(dir, { recursive: true, force: true });
  });

  it("runs only signed deliveries, shows the secret once, and keeps it sealed on disk", async () => {
    const created = manager.create({ name: "Pull requests", prompt: "Review it", botId: "milo-1" });
    const url = webhookCredential(ingress.baseUrl, created.webhook.endpointId, created.secret).url;
    const post = (headers: Record<string, string>) => fetch(url, { method: "POST", headers: { "content-type": "application/json", ...headers }, body });
    expect((await post({})).status).toBe(202);

    expect(() => manager.setSigning(created.webhook.id, { scheme: "stripe" })).toThrow(/paste/);
    const set = manager.setSigning(created.webhook.id, { scheme: "github" })!;
    expect(set.secret).toMatch(/^whsig_/);
    expect(set.webhook.signing).toEqual({ scheme: "github" });
    expect(JSON.stringify(manager.list())).not.toContain(set.secret);
    expect(readFileSync(join(dir, "webhooks.json"), "utf8")).not.toContain(set.secret);

    const unsigned = await post({});
    expect(unsigned.status).toBe(401);
    expect(await unsigned.json()).toEqual({ error: "Webhook signature is missing (X-Hub-Signature-256)" });
    expect((await post({ "x-hub-signature-256": `sha256=${hex("wrong", body)}` })).status).toBe(401);
    expect(queued).toHaveLength(1);
    expect((await post({ "x-hub-signature-256": `sha256=${hex(set.secret, body)}` })).status).toBe(202);
    expect(queued).toHaveLength(2);
    expect(manager.listAttempts().filter((attempt) => attempt.outcome === "rejected").map((attempt) => attempt.statusCode)).toEqual([401, 401]);

    const rotated = manager.setSigning(created.webhook.id, { scheme: "github" })!;
    expect(rotated.secret).not.toBe(set.secret);
    expect((await post({ "x-hub-signature-256": `sha256=${hex(set.secret, body)}` })).status).toBe(401);
    expect(manager.clearSigning(created.webhook.id)?.signing).toBeUndefined();
    expect((await post({})).status).toBe(202);
  });
});
