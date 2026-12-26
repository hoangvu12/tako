import { onlyComputer } from "../../packages/shared/computers.ts";
import { buildOffersPlace } from "../../packages/shared/removed-places.ts";
import { serverLine } from "./server-lines.ts";
import type { Store } from "./store.ts";

export function moveOffRemovedPlaces(store: Store, builtInBrowserEnabled: boolean, language: string | undefined): void {
  for (const bot of store.bots) {
    for (const task of store.tasks(bot.id)) {
      if (task.surface && !buildOffersPlace(task.surface, builtInBrowserEnabled)) store.patchTask(bot.id, task.threadId, { surface: undefined, surfaceSource: undefined });
    }
    const place = bot.computer;
    if (place === undefined || place === "off" || onlyComputer(place)) continue;
    store.patchBot(bot.id, { computer: undefined });
    if (place === "browser" && !builtInBrowserEnabled) store.appendMessage(bot.threadId, { role: "bot", kind: "activity", tool: { name: serverLine(language, "server.removedPlaces.browser"), ok: true } });
  }
}
