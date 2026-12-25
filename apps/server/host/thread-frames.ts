import type { BotThreadsFrame, WireBot } from "../../../packages/shared/wire.ts";

type Payload = Record<string, unknown>;
type SentThreads = Map<string, { json: string; busy: boolean }>;

const dataLine = (payload: object) => `data: ${JSON.stringify(payload)}\n\n`;

export const takesChangedThreads = (client: { changedThreads: boolean; admin: boolean; viewer: { kind: string } }, visible: { filtersThreads: boolean }) =>
  client.changedThreads && client.admin && client.viewer.kind === "all" && !visible.filtersThreads;

export function createThreadFrames(botFrameNow: (botId: string) => Payload | null, isRelayed: (payload: Payload) => boolean) {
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
      if (!payload || isRelayed(payload)) {
        forget(botId);
        return "";
      }
      noteWhole(payload.bot as WireBot);
      return dataLine(payload);
    }).join("");
  }

  return function noteSentAndShorten(payload: Payload, whole: string): string | undefined {
    if (payload.kind === "bot.deleted") forget(String(payload.botId));
    if (payload.kind !== "bot") return undefined;
    const bot = payload.bot as WireBot;
    if (isRelayed(payload)) {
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
