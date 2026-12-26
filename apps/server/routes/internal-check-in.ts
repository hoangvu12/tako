import { z } from "zod";

import { JOB_OFFER_ACTION_CHARS, JOB_OFFER_ICONS, MAX_JOB_OFFERS } from "../../../packages/shared/check-in.ts";
import type { CheckIn } from "../check-in/check-in.ts";
import { CHECK_IN_MESSAGE_PATH } from "../drivers/agents-check-in-tool.ts";
import { PASS, type RouteHandler } from "./table.ts";

const words = (max: number) => z.string().trim().min(1).max(max);
const messageSchema = z.strictObject({
  text: words(4000),
  about: words(120).transform((about) => about.replace(/\s+/g, " ")),
  offers: z.array(z.strictObject({
    title: words(120),
    reason: words(240),
    instructions: words(8000),
    action: words(JOB_OFFER_ACTION_CHARS).optional(),
    icon: z.enum(JOB_OFFER_ICONS).optional().catch(undefined),
    siteUrl: z.url({ protocol: /^https$/ }).max(2048).optional(),
  })).max(MAX_JOB_OFFERS).optional(),
});

export function createInternalCheckInRoutes(deps: { checkIn: CheckIn; threadId: string; readBody(): Promise<unknown> }): RouteHandler {
  return async ({ res, path, method, json }) => {
    if (method !== "POST" || path !== CHECK_IN_MESSAGE_PATH) return PASS;
    const message = messageSchema.safeParse(await deps.readBody());
    if (!message.success) return json(res, 400, { error: `Not sent: ${z.prettifyError(message.error)}` });
    const answer = deps.checkIn.holdMessage(deps.threadId, message.data);
    return json(res, "error" in answer ? 409 : 200, answer);
  };
}
