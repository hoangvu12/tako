import type { client } from "../memory-eval/client.ts";
import type { Case } from "./cases.ts";

type Api = ReturnType<typeof client>;

export const FIRST_PAUSE = { quietPolls: 1, startMs: 400, pollMs: 500 };

export async function prepare(api: Api, item: Case, bot: { id: string }, model: string): Promise<string> {
  const setup = item.setup ?? {};
  const others = new Map<string, string>();
  for (const name of setup.bots ?? []) others.set(name, (await api.createBot(name, model)).id);
  const send = async (botId: string, threadId: string, lines: string[]) => {
    for (const text of lines) {
      await api.call("POST", `/api/bots/${botId}/messages`, { text, threadId });
      await api.waitIdle(threadId, 240_000, FIRST_PAUSE);
    }
  };
  const seeds = setup.seed ?? [];
  for (const seed of seeds) {
    const where = seed.where;
    if (where === "here") continue;
    if (where === "own") await send(bot.id, await api.newThread(bot.id), seed.lines);
    else {
      const id = others.get(where.bot)!;
      await send(id, await api.newThread(id), seed.lines);
    }
  }
  const threadId = await api.newThread(bot.id);
  for (const seed of seeds) if (seed.where === "here") await send(bot.id, threadId, seed.lines);
  return threadId;
}
