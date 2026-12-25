import { z } from "zod";

import { whyNotOnline, type DeviceLink } from "../device-link/link.ts";
import { DeviceLinkError, linkRoute } from "../device-link/route.ts";
import { readMessageText, recentMessages } from "../message-db.ts";
import { searchOwnMessages } from "../own-message-search.ts";
import type { BotRecord, Store } from "../store.ts";
import type { createPastChats } from "./past-chats-host.ts";

const DEADLINE_MS = 10_000;
export const SESSION_READ_MAX_CHARS = 8_000;

const range = z.object({ since: z.number().optional(), until: z.number().optional() }).optional();
const recall = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("messages"), q: z.string(), range, limit: z.number() }),
  z.object({ kind: z.literal("chats"), q: z.string(), range, limit: z.number().optional() }),
  z.object({ kind: z.literal("message"), threadId: z.string(), messageId: z.string() }),
  z.object({ kind: z.literal("page"), threadId: z.string(), params: z.string() }),
]);
type Recall = z.infer<typeof recall>;
type Reply = { status: number; body: Record<string, unknown> };

const chatRecall = linkRoute("chat-recall", z.object({ botId: z.string().min(1), recall }), z.object({ status: z.number().int(), body: z.record(z.string(), z.unknown()) }));

export const cutToRead = (text: string) => (text.length > SESSION_READ_MAX_CHARS ? `${text.slice(0, SESSION_READ_MAX_CHARS)}…` : text);

export function createOtherBotChats(deps: {
  link: Pick<DeviceLink, "id" | "name" | "devices" | "call" | "handle">;
  bot(id: string): BotRecord | undefined;
  recallThreads(bot: BotRecord): string[];
  guestDriven(threadId: string): boolean;
  store: Pick<Store, "taskByThread">;
  pastChats: ReturnType<typeof createPastChats>;
}) {
  const { link, pastChats } = deps;

  function answerHere(bot: BotRecord, asked: Recall): Reply {
    const threads = deps.recallThreads(bot).filter((threadId) => !deps.guestDriven(threadId)), other = { bot, threads }, unused = { botId: bot.id, fromThreadId: "", recall: () => threads };
    const title = (threadId: string) => deps.store.taskByThread(bot.id, threadId)?.title;
    switch (asked.kind) {
      case "chats": return pastChats.list({ ...unused, other, q: asked.q, range: asked.range, limit: asked.limit ?? 0 });
      case "page": return pastChats.read({ ...unused, other, threadId: asked.threadId, params: new URLSearchParams(asked.params) });
      case "messages": {
        const hits = asked.q ? searchOwnMessages(asked.q, threads, asked.limit, asked.range) : recentMessages(threads, asked.range ?? {}, asked.limit);
        return { status: 200, body: { otherBot: bot.name, hits: hits.map((hit) => ({ ...hit, task: title(hit.threadId), current: false })) } };
      }
      case "message": {
        const message = threads.includes(asked.threadId) ? readMessageText(asked.threadId, asked.messageId) : null;
        return message ? { status: 200, body: { ...message, otherBot: bot.name, text: cutToRead(message.text), task: title(asked.threadId) } }
          : { status: 404, body: { error: `no such message in ${bot.name}'s chats` } };
      }
    }
  }

  link.handle(chatRecall, async ({ botId, recall: asked }) => {
    const bot = deps.bot(botId);
    if (!bot) throw new DeviceLinkError(404, `That bot doesn't run on ${link.name} now.`);
    return answerHere(bot, asked);
  });

  return async (target: { id: string; name: string; owner?: string }, asked: Recall): Promise<Reply> => {
    const bot = deps.bot(target.id);
    if (bot) return answerHere(bot, asked);
    const device = link.devices().find((one) => one.id === target.owner);
    if (!device?.online) return { status: 503, body: { error: `${device ? whyNotOnline(device) : "Its device is not linked."} ${target.name} runs there, so its chats can't be read now.` } };
    try {
      return await link.call(device.id, chatRecall, { botId: target.id, recall: asked }, { timeoutMs: DEADLINE_MS });
    } catch (error) {
      return { status: 503, body: { error: error instanceof DeviceLinkError && error.status < 500 ? `${device.name}: ${error.message}` : `${device.name} didn't answer in ${DEADLINE_MS / 1_000} s, so ${target.name}'s chats can't be read now.` } };
    }
  };
}
