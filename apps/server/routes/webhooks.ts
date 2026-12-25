// The person's side of webhook automations. Deliveries land on a separate webhook-only listener (loopback and the tailnet
// address), so neither a relay nor the tailnet exposes the rest of the control surface. Only the list is a client route; the rest, the address included, needs admin.
import { webhookCredential } from "../webhook-ingress.ts";
import type { WebhookManager } from "../webhooks.ts";
import { PASS, type RouteContext, type RouteHandler } from "./table.ts";

export interface WebhookRouteDeps {
  webhooks: WebhookManager;
  ingress: () => { available: boolean; baseUrl: string; error?: string };
}

export function createWebhookRoutes({ webhooks, ingress }: WebhookRouteDeps): RouteHandler {
  const withCredential = (webhook: { endpointId: string }, secret: string) => {
    const status = ingress();
    return { ingress: status, credential: webhookCredential(status.baseUrl, webhook.endpointId, secret) };
  };
  return async ({ req, res, path, method, json, readBody }: RouteContext) => {
    if (path === "/api/webhooks" && method === "GET") {
      return json(res, 200, { webhooks: webhooks.list(), attempts: webhooks.listAttempts(), ingress: ingress() });
    }
    if (path === "/api/webhooks" && method === "POST") {
      const created = webhooks.create(await readBody(req));
      return json(res, 201, { webhook: created.webhook, ...withCredential(created.webhook, created.secret) });
    }
    const match = path.match(/^\/api\/webhooks\/([\w-]+)(?:\/(rotate|test|address|signing))?$/);
    if (!match) return PASS;
    const id = match[1]!;
    if (!webhooks.list().some((webhook) => webhook.id === id)) return json(res, 404, { error: "no such webhook" });
    if (match[2] === "test" && method === "POST") {
      const result = webhooks.test(id, await readBody(req));
      return result ? json(res, 202, result) : json(res, 404, { error: "no such webhook" });
    }
    if (match[2] === "rotate" && method === "POST") {
      const rotated = webhooks.rotateSecret(id);
      return rotated ? json(res, 200, { webhook: rotated.webhook, ...withCredential(rotated.webhook, rotated.secret) }) : json(res, 404, { error: "no such webhook" });
    }
    // The signing secret is answered only here, when it is set: nothing reads it back later.
    if (match[2] === "signing" && method === "POST") {
      const signed = webhooks.setSigning(id, await readBody(req));
      return signed ? json(res, 200, { webhook: signed.webhook, signingSecret: signed.secret }) : json(res, 404, { error: "no such webhook" });
    }
    if (match[2] === "signing" && method === "DELETE") {
      const webhook = webhooks.clearSigning(id);
      return webhook ? json(res, 200, { webhook }) : json(res, 404, { error: "no such webhook" });
    }
    // The address as it is now, which the owning bot may already have given an app: reading it never replaces it.
    if (match[2] === "address" && method === "GET") {
      const current = webhooks.currentSecret(id, false);
      if (!current) return json(res, 404, { error: "no such webhook" });
      if (!current.secret) return json(res, 404, { error: "this address was made before addresses were kept", kept: false });
      return json(res, 200, { webhook: current.webhook, ...withCredential(current.webhook, current.secret) });
    }
    if (!match[2] && method === "PATCH") {
      const webhook = webhooks.update(id, await readBody(req));
      return webhook ? json(res, 200, { webhook }) : json(res, 404, { error: "no such webhook" });
    }
    if (!match[2] && method === "DELETE") {
      return webhooks.remove(id) ? json(res, 200, { ok: true }) : json(res, 404, { error: "no such webhook" });
    }
    return PASS;
  };
}
