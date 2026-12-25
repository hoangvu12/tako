// POST /api/bots/:id/helper-followup (routes/bot-messages.ts): Dusk's follow-up after its first look around, written
// once under its intro as a real bot message. Its client says what it saw (an AI, the apps); the counts are the server's.
import { z } from "zod";

import { englishFollowup, type HelperFollowupFacts } from "../../packages/shared/helper-followup.ts";
import { isJob } from "./first-message-job.ts";
import type { BotRecord, Message } from "./store.ts";

const appName = z.string().transform((name) => name.replace(/\p{Cc}+/gu, " ").replace(/\s+/g, " ").trim())
  .pipe(z.string().min(1).max(60));

export const helperFollowupBody = z.object({
  threadId: z.string().regex(/^[\w-]+$/).optional(),
  ai: z.enum(["own", "backup", "none"]),
  apps: z.array(appName).max(20).default([]),
});

/** What Dusk found: what its client saw, with the person's other bots and the routines they run counted here. */
export function followupFacts(
  maus: BotRecord,
  seen: { ai: HelperFollowupFacts["ai"]; apps: readonly string[] },
  bots: readonly BotRecord[],
  routines: readonly { botId: string; enabled: boolean }[],
): HelperFollowupFacts {
  const others = bots.filter((bot) => bot.id !== maus.id && !bot.hidden && !bot.defaultBot && !bot.movedTo);
  const theirs = new Set([maus.id, ...others.map((bot) => bot.id)]);
  return {
    ai: seen.ai,
    apps: [...new Set(seen.apps)],
    bots: others.length,
    routines: routines.filter((routine) => routine.enabled && theirs.has(routine.botId)).length,
  };
}

/** The follow-up to append to `transcript`, or the one already there: a conversation gets one, under Dusk's intro.
 * `skip`: the person's first line after the intro already gave Dusk a job, so a "here's what I found" would only
 * land between their ask and its answer. */
export function helperFollowup(transcript: readonly Message[], facts: () => HelperFollowupFacts):
  { existing: Message } | { append: Omit<Message, "id" | "at"> } | { skip: true } | null {
  const intro = transcript.findIndex((message) => message.helperIntro);
  if (intro < 0) return null;
  const existing = transcript.find((message) => message.helperFollowup);
  if (existing) return { existing };
  const first = transcript.slice(intro + 1).find((message) => message.role === "user");
  if (first && isJob(first.text)) return { skip: true };
  const found = facts();
  return { append: { role: "bot", kind: "text", text: englishFollowup(found), helperFollowup: found } };
}
