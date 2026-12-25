import type { Store } from "../store.ts";
import { PASS, type RouteHandler } from "./table.ts";

export interface BotOrderRouteDeps {
  store: Pick<Store, "bot" | "reorderBots">;
}

/** The fleet's order is one list every client shows (the desktop sidebar, a phone's roster). A reorder names only
 * the bots it moves (packages/shared/bot-order.ts); the rest keep their places. */
export function createBotOrderRoutes(deps: BotOrderRouteDeps): RouteHandler {
  const { store } = deps;
  return async ({ req, res, path, method, json, readBody }) => {
    if (path !== "/api/bots/order" || method !== "PUT") return PASS;
    const body = await readBody(req);
    const botIds: unknown = body && typeof body === "object" && !Array.isArray(body) && Object.keys(body).every((key) => key === "botIds")
      ? (body as { botIds?: unknown }).botIds : undefined;
    if (!Array.isArray(botIds) || !botIds.length || botIds.some((id) => typeof id !== "string" || !id) || new Set(botIds).size !== botIds.length) {
      return json(res, 400, { error: "botIds must be a non-empty array of distinct bot ids" });
    }
    for (const id of botIds as string[]) {
      if (!store.bot(id)) return json(res, 400, { error: `unknown bot: ${id}` });
    }
    const bots = store.reorderBots(botIds as string[]);
    if (!bots) return json(res, 400, { error: "botIds must be a non-empty array of distinct bot ids" });
    return json(res, 200, { botIds: bots.map((bot) => bot.id) });
  };
}
