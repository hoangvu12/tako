import { z } from "zod";

import { mainBotOf, type MainBotChoice } from "../../../packages/shared/check-in.ts";
import { copyMainBotNotes } from "../host/main-bot-notes.ts";
import { proactiveOwner } from "../host/proactive-owner.ts";
import type { Store } from "../store.ts";
import { PASS, type RouteHandler } from "./table.ts";

export interface MainBotRouteDeps {
  store: Pick<Store, "bots" | "bot">;
  chosen(): string | null;
  choose(botId: string | null): void;
  homeIsElsewhere(): boolean;
}

const choiceSchema = z.strictObject({ botId: z.string().regex(/^[\w-]+$/).nullable() });

export function mainBotRefusal(store: Pick<Store, "bots">, botId: string, then: "delete" | "archive"): string | null {
  const main = proactiveOwner(store);
  return main?.id === botId ? `${main.name} is your main bot. Replace it with a different bot first, then ${then} it.` : null;
}

export function createMainBotRoutes({ store, chosen, choose, homeIsElsewhere }: MainBotRouteDeps): RouteHandler {
  function refusal(botId: string): { status: number; error: string } | null {
    const bot = store.bot(botId);
    if (!bot || bot.movedTo) return { status: 404, error: "no such bot" };
    if (bot.hidden) return { status: 409, error: `${bot.name} is archived. Restore it first, then make it the main bot.` };
    if (homeIsElsewhere()) return { status: 409, error: `${bot.name} is not on your home device, where the main bot lives. Move it there first.` };
    return null;
  }

  return async ({ req, res, path, method, json, readBody }) => {
    if (path !== "/api/main-bot") return PASS;
    if (method !== "GET" && method !== "PUT") return json(res, 405, { error: "method not allowed" });
    if (method === "PUT") {
      const asked = choiceSchema.safeParse(await readBody(req));
      if (!asked.success) return json(res, 400, { error: "send {botId}, a bot's id or null" });
      const { botId } = asked.data, refused = botId === null ? null : refusal(botId);
      if (refused) return json(res, refused.status, { error: refused.error });
      const before = proactiveOwner(store), next = mainBotOf(store.bots, botId);
      const copied = before && next && before.id !== next.id ? copyMainBotNotes(before.id, next.id) : null;
      choose(botId);
      copied?.removeFromOldBot();
    }
    const choice: MainBotChoice = { botId: chosen() };
    return json(res, 200, choice);
  };
}
