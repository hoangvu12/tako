import { randomUUID } from "node:crypto";

import { defaultBotPerson } from "../../packages/shared/default-bot.ts";
import type { StaysBehind } from "../../packages/shared/device-move.ts";
import type { ApprovedLists } from "./home/home.ts";
import type { HomeIndex } from "./home-index/device.ts";
import type { HostedBot } from "./remote-threads/persona.ts";
import type { BotRecord, Store } from "./store.ts";
import { UNTITLED_THREAD } from "./thread-title.ts";
import type { WaitManager, WaitRecord } from "./waits.ts";

export const homeElsewhere = (chosenHome: string | null, self: string): boolean => chosenHome !== null && chosenHome !== self;

export function retireDuskBotOffHome(deps: {
  store: Pick<Store, "bots">;
  self: string;
  chosenHome(): string | null;
  index: Pick<HomeIndex, "lastRead" | "gap">;
  moveTo(botId: string, deviceId: string, approved: { at: number; list: readonly StaysBehind[] }, into?: string): void;
  approval(): { at: number; lists: ApprovedLists };
  holdsForHome(): boolean;
}): void {
  const home = deps.chosenHome();
  if (!home || !homeElsewhere(home, deps.self)) return;
  const found = deps.store.bots.find((bot) => bot.defaultBot && !defaultBotPerson(bot) && !bot.movedTo);
  if (!found) return;
  const view = deps.index.lastRead();
  if (!view || deps.index.gap() || !view.devices.some((device) => device.id === home)) return;
  const homeDusk = view.bots.find((row) => row.owner === home && row.defaultBot && !defaultBotPerson(row));
  if (homeDusk && deps.holdsForHome()) return;
  const { at, lists } = deps.approval();
  deps.moveTo(found.id, home, { at, list: lists[deps.self] ?? [] }, homeDusk?.id);
}

export async function leaveToHomesMainBot(deps: {
  store: Pick<Store, "bot" | "patchBot" | "deleteBot" | "messagesFor">;
  waits: Pick<WaitManager, "all" | "closeCardAsCancelled">;
  waitTravels(wait: WaitRecord, deviceId: string): boolean;
  keepUnder(bot: HostedBot, from: BotRecord, threadIds: string[]): void;
  handOver(fromBotId: string, toBotId: string): Promise<void>;
}, botId: string, main: { ownerDeviceId: string; botId: string }): Promise<void> {
  const { store } = deps;
  await deps.handOver(botId, main.botId);
  const own = store.bot(botId)!;
  for (const wait of deps.waits.all()) if (wait.botId === botId && !deps.waitTravels(wait, main.ownerDeviceId)) deps.waits.closeCardAsCancelled(wait);
  const used = (own.tasks ?? []).filter((task) => task.title !== UNTITLED_THREAD || store.messagesFor(task.threadId).some((message) => !message.helperIntro)).map((task) => task.threadId);
  deps.keepUnder(main, own, used);
  const left = store.bot(botId)!;
  store.patchBot(botId, { defaultBot: undefined, chiefOfStaff: undefined, sidebarHidden: undefined, threadId: left.tasks?.[0]?.threadId ?? randomUUID() });
  store.deleteBot(botId);
}
