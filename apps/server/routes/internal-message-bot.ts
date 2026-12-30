import { z } from "zod";

import type { BotMessages, WritingTurn } from "../host/bot-messages.ts";
import { PEER_MESSAGE_MAX } from "../peer-brief.ts";
import { PASS, type RouteHandler } from "./table.ts";

const call = z.object({
  bot: z.string().trim().min(1).max(128),
  message: z.string().trim().min(1).max(PEER_MESSAGE_MAX),
  act: z.boolean(),
  files: z.array(z.string().trim().min(1)).max(10).default([]),
});

export interface MessageBotRouteDeps {
  turn: WritingTurn;
  messages: Pick<BotMessages, "write">;
  readBody(): Promise<unknown>;
  settled(named: string, status: number): void;
}

export function createMessageBotRoute({ turn, messages, readBody, settled }: MessageBotRouteDeps): RouteHandler {
  return async ({ res, path, method, json }) => {
    if (method !== "POST" || path !== "/api/internal/message-bot") return PASS;
    const parsed = call.safeParse(await readBody());
    if (!parsed.success) return json(res, 400, { error: `Nothing was sent. message_bot takes bot (an id or a name), message (1-${PEER_MESSAGE_MAX} characters), act (true or false) and files (up to 10 full paths).` });
    const written = await messages.write(turn, parsed.data);
    const status = "refused" in written ? 403 : 200;
    settled(parsed.data.bot, status);
    return "refused" in written ? json(res, status, { error: `Nothing was sent. ${written.refused}` }) : json(res, status, written);
  };
}
