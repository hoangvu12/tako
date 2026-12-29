import { z } from "zod";

import { readyToForward, type ForwardSource } from "../forwarding/prepare.ts";
import type { Store } from "../store.ts";
import { PASS, type RouteHandler } from "./table.ts";

export interface ForwardRouteDeps {
  store: Pick<Store, "botByThread" | "messagesFor">;
  docs: ForwardSource["docs"];
  document: ForwardSource["document"];
  messageFileRootsForThread(senderId: string, threadId: string): string[];
}

const forwardBody = z.object({ part: z.union([z.object({ path: z.string() }), z.object({ offset: z.number().int().min(0) }), z.object({ url: z.string() })]).optional() });

export function createForwardRoutes({ store, docs, document, messageFileRootsForThread }: ForwardRouteDeps): RouteHandler {
  return async ({ req, res, path, method, json, readBody }) => {
    const [, threadId, messageId] = /^\/api\/threads\/([\w-]+)\/messages\/([\w-]+)\/forward$/.exec(path) ?? [];
    if (!threadId || method !== "POST") return PASS;
    const body = forwardBody.safeParse(await readBody(req));
    if (!body.success) return json(res, 400, { error: "part must name one file or link of the message" });
    const bot = store.botByThread(threadId);
    const messages = bot ? store.messagesFor(threadId) : [];
    const message = messages.find(({ id }) => id === messageId);
    if (!bot || !message) return json(res, 404, { error: "no such message" });
    const ready = await readyToForward({ message, messages, bot, roots: messageFileRootsForThread(bot.id, threadId), docs, document }, body.data.part);
    return json(res, 200, ready);
  };
}
