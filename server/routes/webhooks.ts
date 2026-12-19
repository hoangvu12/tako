// The person's side of webhook automations. Deliveries land on a separate webhook-only listener (loopback and the tailnet
// address), so neither a relay nor the tailnet exposes the rest of the control surface. Only the list is a client route; the rest, the address included, needs admin.
import { routineVisible, webhookVisible } from "../bot-visibility.ts";
import type { RequestAuth } from "../request-auth.ts";
import { webhookCredential } from "../webhook-ingress.ts";
import type { WebhookManager } from "../webhooks.ts";
import { PASS, type RouteContext, type RouteHandler } from "./table.ts";

export interface WebhookRouteDeps {
  webhooks: WebhookManager;
  ingress: () => { available: boolean; baseUrl: string; error?: string };
  visible: (auth: RequestAuth) => { everything: boolean; bot(id: string): boolean; group(id: string): boolean };
  /** Where a routine runs, or null when there is no routine with that id. */
  routine: (routineId: string) => { botId?: unknown; groupId?: unknown } | null;
}

const fields = (body: unknown): Record<string, unknown> => body && typeof body === "object" && !Array.isArray(body) ? body as Record<string, unknown> : {};

/** True when a named bot, or the room it would post in, is one the viewer cannot see. A missing or malformed bot id is
 *  left to the manager, which answers it with its own 400. */
function hiddenTarget(botId: unknown, groupId: unknown, seen: Parameters<typeof webhookVisible>[1]): boolean {
  if (typeof botId !== "string" || !botId.trim()) return false;
  return !webhookVisible({ botId: botId.trim(), groupId: typeof groupId === "string" ? groupId.trim() : null }, seen);
}

/** True when a named routine is missing or one the viewer cannot see, so the two answer alike. A malformed id is left to
 *  the manager's own 400. */
function hiddenRoutine(routineId: unknown, routine: WebhookRouteDeps["routine"], seen: Parameters<typeof routineVisible>[1]): boolean {
  if (typeof routineId !== "string" || !routineId) return false;
  const found = routine(routineId);
  return !found || !routineVisible(found, seen);
}

export function createWebhookRoutes({ webhooks, ingress, visible, routine }: WebhookRouteDeps): RouteHandler {
  const withCredential = (webhook: { endpointId: string }, secret: string) => {
    const status = ingress();
    return { ingress: status, credential: webhookCredential(status.baseUrl, webhook.endpointId, secret) };
  };
  return async ({ req, res, path, method, auth, json, readBody }: RouteContext) => {
    if (path === "/api/webhooks" && method === "GET") {
      const seen = visible(auth);
      const shownHooks = webhooks.list().filter((webhook) => webhookVisible(webhook, seen));
      const shownIds = new Set(shownHooks.map((webhook) => webhook.id));
      return json(res, 200, { webhooks: shownHooks, attempts: webhooks.listAttempts().filter((attempt) => seen.everything || shownIds.has(attempt.webhookId)), ingress: ingress() });
    }
    if (path === "/api/webhooks" && method === "POST") {
      const body = await readBody(req);
      // A new webhook may only be made for a bot, posted into a room, or run a routine the viewer can see; an unseen one
      // answers as a missing one does.
      const asked = fields(body);
      const seen = visible(auth);
      if (hiddenTarget(asked.botId, asked.groupId, seen) || hiddenRoutine(asked.routineId, routine, seen)) return json(res, 404, { error: "no such webhook" });
      const created = webhooks.create(body);
      return json(res, 201, { webhook: created.webhook, ...withCredential(created.webhook, created.secret) });
    }
    const match = path.match(/^\/api\/webhooks\/([\w-]+)(?:\/(rotate|test|address|signing))?$/);
    if (!match) return PASS;
    const id = match[1]!;
    // Every change to one webhook asks the same question first: may this viewer see the bot it belongs to, and the
    // room it posts in? A webhook is the bot's own automation, so a viewer who cannot see the bot has no business
    // renaming it, rotating its address, changing its signing or deleting it.
    const shown = webhooks.list().find((webhook) => webhook.id === id);
    if (!shown || !webhookVisible(shown, visible(auth))) return json(res, 404, { error: "no such webhook" });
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
      if (!current || !webhookVisible(current.webhook, visible(auth))) return json(res, 404, { error: "no such webhook" });
      if (!current.secret) return json(res, 404, { error: "this address was made before addresses were kept", kept: false });
      return json(res, 200, { webhook: current.webhook, ...withCredential(current.webhook, current.secret) });
    }
    if (!match[2] && method === "PATCH") {
      const body = await readBody(req);
      // Moving it to another bot or room asks the same question of where it is going.
      const asked = fields(body);
      const botId = asked.botId === undefined ? shown.botId : asked.botId;
      const groupId = asked.groupId === undefined ? shown.groupId : asked.groupId;
      if (hiddenTarget(botId, groupId, visible(auth))) return json(res, 404, { error: "no such webhook" });
      const webhook = webhooks.update(id, body);
      return webhook ? json(res, 200, { webhook }) : json(res, 404, { error: "no such webhook" });
    }
    if (!match[2] && method === "DELETE") {
      return webhooks.remove(id) ? json(res, 200, { ok: true }) : json(res, 404, { error: "no such webhook" });
    }
    return PASS;
  };
}
