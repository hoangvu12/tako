// What a case sets up before the turn under test, through the app's own routes: more bots, real turns in other chats,
// other bots' chats, real turns earlier in the thread under test, and a fold of that thread.
import type { client } from "../memory-eval/client.ts";
import type { Case } from "./cases.ts";

type Api = ReturnType<typeof client>;
type Wait = (api: Api, threadId: string, timeoutMs: number) => Promise<string>;

export async function prepare(api: Api, item: Case, bot: { id: string }, model: string, wait: Wait): Promise<string> {
  const setup = item.setup ?? {};
  const others = new Map<string, string>();
  for (const name of setup.bots ?? []) others.set(name, (await api.createBot(name, model)).id);
  const send = async (botId: string, threadId: string, lines: string[]) => {
    for (const text of lines) {
      await api.call("POST", `/api/bots/${botId}/messages`, { text, threadId });
      await wait(api, threadId, 240_000);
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
