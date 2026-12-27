import { buildOffersPlace } from "../../packages/shared/removed-places.ts";
import type { Store } from "./store.ts";

export function moveOffRemovedPlaces(store: Store, builtInBrowserEnabled: boolean): void {
  for (const bot of store.bots) {
    for (const task of store.tasks(bot.id)) {
      if (task.surface && !buildOffersPlace(task.surface, builtInBrowserEnabled)) store.patchTask(bot.id, task.threadId, { surface: undefined, surfaceSource: undefined });
    }
  }
}
