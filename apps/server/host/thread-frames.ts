import type { BotThreadsFrame, WireBot } from "../../../packages/shared/wire.ts";
import { RELAYED_FIELD } from "../device-bots/serve.ts";

type Payload = Record<string, unknown>;
type SentThreads = Map<string, { json: string; busy: boolean }>;

const dataLine = (payload: object) => `data: ${JSON.stringify(payload)}\n\n`;

export function createThreadFrames(botFrameNow: (botId: string) => Payload | null) {
  const sent = new Map<string, SentThreads>();
  const shortSinceWhole = new Set<string>();

  function forget(botId: string): void {
    sent.delete(botId);
    shortSinceWhole.delete(botId);
  }

  function noteWhole(bot: WireBot): SentThreads {
    const threads: SentThreads = new Map((bot.tasks ?? []).map((task) => [task.threadId, { json: JSON.stringify(task), busy: task.busy === true }]));
    sent.set(bot.id, threads);
    shortSinceWhole.delete(bot.id);
    return threads;
  }

  function wholeFramesOwed(): string {
    return [...shortSinceWhole].map((botId) => {
      const payload = botFrameNow(botId);
      if (!payload || payload[RELAYED_FIELD]) {
        forget(botId);
        return "";
      }
      noteWhole(payload.bot as WireBot);
      return dataLine(payload);
    }).join("");
  }

  /** What a page that asked for changed threads only gets in place of `whole`, the payload's text on every other stream;
   * undefined when it gets `whole` too. Each short frame builds on the bot frame before it, so all of them come through
   * here in the order they are sent. When a turn ends, each bot sent short frames since its last whole one is sent whole. */
  return function shortFrame(payload: Payload, whole: string): string | undefined {
    if (payload.kind === "bot.deleted") forget(String(payload.botId));
    if (payload.kind !== "bot") return undefined;
    const bot = payload.bot as WireBot;
    if (payload[RELAYED_FIELD]) {
      forget(bot.id);
      return undefined;
    }
    const before = sent.get(bot.id);
    const now = noteWhole(bot);
    if (!before || !bot.tasks) return undefined;
    const turnEnded = [...before].some(([threadId, was]) => was.busy && !now.get(threadId)?.busy);
    if (turnEnded) return shortSinceWhole.size ? whole + wholeFramesOwed() : undefined;
    if ("messages" in bot) return undefined;
    const short: BotThreadsFrame = {
      kind: "bot.threads",
      bot: { ...bot, tasks: bot.tasks.filter(({ threadId }) => before.get(threadId)?.json !== now.get(threadId)!.json) },
      threadIds: bot.tasks.map(({ threadId }) => threadId),
    };
    const text = whole.slice(0, whole.indexOf("\n") + 1) + dataLine(short);
    if (text.length >= whole.length) return undefined;
    shortSinceWhole.add(bot.id);
    return text;
  };
}
