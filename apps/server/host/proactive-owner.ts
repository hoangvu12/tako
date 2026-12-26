import { mainBotOf } from "../../../packages/shared/check-in.ts";
import type { BotRecord, Store } from "../store.ts";

let chosenMainBot: () => string | null = () => null;

export function followMainBotChoice(read: () => string | null): void {
  chosenMainBot = read;
}

export function proactiveOwner(store: Pick<Store, "bots">): BotRecord | null {
  return mainBotOf(store.bots, chosenMainBot()) ?? null;
}
