import { z } from "zod";

import { SENT_FILTERS } from "../../../packages/shared/sent-things.ts";
import type { Library } from "../sent-things/library.ts";
import type { BotRecord } from "../store.ts";
import { PASS, type RouteHandler } from "./table.ts";

const LONGEST_SEARCH = 2_000;
const asked = z.object({
  filter: z.enum(SENT_FILTERS).catch("all"),
  q: z.string().catch("").transform((words) => words.slice(0, LONGEST_SEARCH)),
  limit: z.coerce.number().int().min(1).catch(60),
});
const pin = z.union([
  z.object({ pinned: z.boolean(), documentId: z.string() }),
  z.object({ pinned: z.boolean(), threadId: z.string(), messageId: z.string(), part: z.number().int().nonnegative() }),
]);

export function sentThingsRoutes(deps: { library: Library; bot(id: string): BotRecord | undefined | null }): RouteHandler {
  return async ({ req, res, url, path, method, json, readBody }) => {
    let m = path.match(/^\/api\/bots\/([\w-]+)\/sent$/);
    if (m && method === "GET") {
      const bot = deps.bot(m[1]!);
      if (!bot) return json(res, 404, { error: "No such bot." });
      const { filter, q, limit } = asked.parse(Object.fromEntries(url.searchParams));
      return json(res, 200, await deps.library.list(bot, { filter, words: q, limit }));
    }
    m = path.match(/^\/api\/bots\/([\w-]+)\/sent\/pin$/);
    if (m && method === "PUT") {
      const bot = deps.bot(m[1]!);
      if (!bot) return json(res, 404, { error: "No such bot." });
      const wanted = pin.safeParse(await readBody(req).catch(() => null));
      if (!wanted.success) return json(res, 400, { error: "Say pinned, and either documentId or threadId, messageId and part." });
      return await deps.library.pin(bot, wanted.data) ? json(res, 200, { ok: true }) : json(res, 404, { error: "That is not in this bot's Library any more." });
    }
    return PASS;
  };
}
