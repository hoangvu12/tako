import { z } from "zod";

import {
  CHECK_IN_HAND_IN_TOOL, CHECK_IN_LIST_TOOL, CHECK_IN_MESSAGE_TOOL, CHECK_IN_NOTE_CHARS, CHECK_IN_READ_TOOL, CHECK_IN_READABLE, CHECK_IN_REPORT_CHARS,
  JOB_OFFER_ACTION_CHARS, JOB_OFFER_ICONS, LOOK_TEXTS, MAX_JOB_OFFERS, type CheckInDid,
} from "../../../packages/shared/check-in.ts";
import type { CheckIn } from "../check-in/check-in.ts";
import type { AllLookNotes } from "../check-in/look-notes.ts";
import { cutForThem } from "../check-in/look-text.ts";
import { readForLook, type Readable } from "../check-in/readable.ts";
import { CHECK_IN_PATHS } from "../drivers/agents-check-in-tool.ts";
import { trackByBot, type ListForBot } from "../to-do/to-do-by-bot.ts";
import { dayOrMinute, TO_DO_CHANGE } from "../to-do/to-do-fields.ts";
import { PASS, type RouteHandler } from "./table.ts";

const words = (max: number) => z.string().trim().min(1).max(max);

const readSchema = z.strictObject({ what: z.enum(CHECK_IN_READABLE), query: z.string().max(200).optional() });

const forThem = z.string().trim().min(1).transform(cutForThem);
const noteText = z.string().trim().max(CHECK_IN_NOTE_CHARS);
const handInSchema = z.strictObject({
  asked: z.array(forThem).min(1).transform((texts) => texts.slice(0, LOOK_TEXTS)),
  found: z.array(forThem).transform((texts) => texts.slice(0, LOOK_TEXTS)),
  note: z.strictObject({ found: noteText, checked: noteText, goOn: noteText }),
  report: words(CHECK_IN_REPORT_CHARS).optional(),
  quietBecause: words(1_000).optional(),
}).refine(({ report, quietBecause }) => (report === undefined) !== (quietBecause === undefined), "Give report or quietBecause, one of the two.");

const listSchema = z.strictObject({ item: z.string().optional(), ...TO_DO_CHANGE })
  .refine(({ item, source }) => item !== undefined || Boolean(source), "Something new needs source: where you found it.")
  .refine(({ item, sameAs }) => item !== undefined || sameAs === undefined, "sameAs needs item: the double that is on the list.");

const messageSchema = z.union([z.strictObject({ takeBack: z.literal(true) }), z.strictObject({
  text: words(4000),
  about: forThem,
  urgent: z.boolean().optional(),
  goodUntil: dayOrMinute.optional(),
  offers: z.array(z.strictObject({
    title: words(120),
    reason: words(240),
    instructions: words(8000),
    action: words(JOB_OFFER_ACTION_CHARS).optional(),
    icon: z.enum(JOB_OFFER_ICONS).optional().catch(undefined),
    siteUrl: z.url({ protocol: /^https$/ }).max(2048).optional(),
  })).max(MAX_JOB_OFFERS).optional(),
})]);

export interface InternalCheckInDeps {
  checkIn: Pick<CheckIn, "handIn" | "holdMessage">;
  looks: Pick<AllLookNotes, "isLookThread" | "did">;
  list: ListForBot;
  readable: Readable;
  threadId: string;
  readBody(): Promise<unknown>;
}
type Answer = { text: string } | { error: string };

export function createInternalCheckInRoutes({ checkIn, looks, list, readable, threadId, readBody }: InternalCheckInDeps): RouteHandler {
  async function track(change: z.infer<typeof listSchema>): Promise<Answer> {
    const tracked = await trackByBot(list, change, "bot");
    if ("error" in tracked) return tracked;
    const { result, item: { state, name } } = tracked.answer;
    const kind: CheckInDid["kind"] = result === "added" ? "listed" : change.sameAs ? "updated" : state === "done" ? "finished" : state === "dropped" ? "dropped" : "updated";
    if (result !== "known") looks.did(threadId, { kind, name });
    return { text: tracked.text };
  }
  const answers: Record<string, (body: unknown) => Answer | Promise<Answer>> = {
    [CHECK_IN_PATHS[CHECK_IN_READ_TOOL]]: async (body) => ({ text: await readForLook(readSchema.parse(body), readable) }),
    [CHECK_IN_PATHS[CHECK_IN_HAND_IN_TOOL]]: (body) => checkIn.handIn(threadId, handInSchema.parse(body)),
    [CHECK_IN_PATHS[CHECK_IN_LIST_TOOL]]: (body) => track(listSchema.parse(body)),
    [CHECK_IN_PATHS[CHECK_IN_MESSAGE_TOOL]]: (body) => checkIn.holdMessage(threadId, messageSchema.parse(body)),
  };
  return async ({ res, path, method, json }) => {
    const answer = method === "POST" ? answers[path] : undefined;
    if (!answer) return PASS;
    if (!looks.isLookThread(threadId)) return json(res, 409, { error: "Only a check-in can do this." });
    try {
      const answered = await answer(await readBody());
      return json(res, "error" in answered ? 409 : 200, answered);
    } catch (error) {
      if (error instanceof z.ZodError) return json(res, 400, { error: `That did not go through: ${z.prettifyError(error)}` });
      throw error;
    }
  };
}
