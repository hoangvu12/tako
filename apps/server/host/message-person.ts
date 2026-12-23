import type { ServerResponse } from "node:http";
import { z } from "zod";

import type { json as sendJson } from "../harness/http.ts";
import { PASS } from "../routes/table.ts";
import type { PlaceInbox } from "./place-inbox.ts";

const MESSAGE_PERSON_PATH = "/api/internal/people/message";
const MESSAGE_PERSON_MAX = 2_000;

const bodySchema = z.object({ to: z.string().trim().max(254).optional(), message: z.string().trim().min(1).max(MESSAGE_PERSON_MAX) }).strict();

export interface MessagePersonContext {
  method: string;
  path: string;
  res: ServerResponse;
  json: typeof sendJson;
  botId: string;
  threadId: string;
  readBody: () => Promise<unknown>;
}

/** The internal call behind message_person. Security: the bot and the conversation are the capability's, never a body field. */
export async function messagePerson(inbox: Pick<PlaceInbox, "message">, ctx: MessagePersonContext): Promise<typeof PASS | void> {
  if (ctx.path !== MESSAGE_PERSON_PATH) return PASS;
  if (ctx.method !== "POST") return ctx.json(ctx.res, 405, { error: "method not allowed" });
  const body = bodySchema.safeParse(await ctx.readBody());
  if (!body.success) return ctx.json(ctx.res, 400, { error: `message_person needs message (up to ${MESSAGE_PERSON_MAX} characters).` });
  const sent = inbox.message(ctx.botId, ctx.threadId, body.data.message);
  return ctx.json(ctx.res, sent.status, sent.status === 200 ? { text: sent.text } : { error: sent.text });
}
