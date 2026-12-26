import type { ServerResponse } from "node:http";
import { z } from "zod";

import { sendDecline, sendKey } from "../../../packages/shared/declined-sends.ts";
import type { json as sendJson } from "../harness/http.ts";
import type { OutboundHold, OutboundHoldBot } from "../outbound-hold.ts";
import { PASS } from "../routes/table.ts";
import type { Message, Store } from "../store.ts";
import type { PlaceInbox } from "./place-inbox.ts";

const MESSAGE_PERSON_PATH = "/api/internal/people/message";
const MESSAGE_PERSON_MAX = 2_000;

const bodySchema = z.object({ message: z.string().trim().min(1).max(MESSAGE_PERSON_MAX) }).strict();

const callOf = (message: string) => ({ slug: "message_person", arguments: { message } });

export interface MessagePersonDeps {
  inbox: Pick<PlaceInbox, "message">;
  hold: Pick<OutboundHold, "hold" | "showSendResult">;
  store: Pick<Store, "messagesFor">;
}

export interface MessagePersonContext {
  method: string;
  path: string;
  res: ServerResponse;
  json: typeof sendJson;
  bot: OutboundHoldBot;
  threadId: string;
  readBody: () => Promise<unknown>;
  active: () => boolean;
}

function hasUnusedApproval(rows: readonly Message[], key: string): boolean {
  let unused = false;
  for (const { card, inbox, text } of rows) {
    if (card?.send?.key === key) unused = card.answered === "allow" && !card.dismissed;
    else if (inbox?.kind === "message" && sendKey([callOf(text ?? "")]) === key) unused = false;
  }
  return unused;
}

/** The internal call behind message_person. Security: the bot and the conversation are the capability's, never a body field. */
export async function messagePerson({ inbox, hold, store }: MessagePersonDeps, ctx: MessagePersonContext): Promise<typeof PASS | void> {
  if (ctx.path !== MESSAGE_PERSON_PATH) return PASS;
  if (ctx.method !== "POST") return ctx.json(ctx.res, 405, { error: "method not allowed" });
  const body = bodySchema.safeParse(await ctx.readBody());
  if (!body.success) return ctx.json(ctx.res, 400, { error: `message_person needs message (up to ${MESSAGE_PERSON_MAX} characters).` });
  const call = callOf(body.data.message);
  const key = sendKey([call]);
  const rows = store.messagesFor(ctx.threadId);
  let approvedCardId: string | undefined;
  if (sendDecline(rows, key) && !hasUnusedApproval(rows, key)) {
    const answer = await hold.hold({ bot: ctx.bot, threadId: ctx.threadId, tool: call.slug, calls: [call], opaque: false, fullAccess: false, active: ctx.active });
    if (!answer.ok) return ctx.json(ctx.res, 409, { error: answer.text });
    approvedCardId = answer.approvedCardId;
  }
  const sent = inbox.message(ctx.bot.id, ctx.threadId, body.data.message);
  hold.showSendResult(ctx.threadId, approvedCardId, { state: sent.status === 200 ? "sent" : "failed" });
  return ctx.json(ctx.res, sent.status, sent.status === 200 ? { text: sent.text } : { error: sent.text });
}
