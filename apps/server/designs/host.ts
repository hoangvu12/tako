import { join } from "node:path";
import type { DesignFrame } from "../../../packages/shared/design/live.ts";
import type { RuntimeEvent } from "../contracts.ts";
import { createDesignRoutes, type DesignRouteDeps } from "../routes/designs.ts";
import type { Message, Store } from "../store.ts";
import { DesignCards } from "./cards.ts";
import { DesignJobs, type DesignJobsDeps } from "./jobs.ts";
import { createListPictures } from "./list-pictures.ts";
import { createOtherBots, type OtherBotsDeps } from "./other-bots.ts";
import { createPicks } from "./picks.ts";
import { pictureOf } from "./picture.ts";
import { DesignStore } from "./store.ts";
import { createViews, type ViewsDeps } from "./views.ts";
import { createDesignWriter } from "./writer.ts";

export interface DesignHostDeps extends Pick<DesignRouteDeps, "chat" | "fromOutside" | "decided">, Pick<DesignJobsDeps, "busy" | "hasWorkLeft">, Omit<OtherBotsDeps, "designs">, ViewsDeps {
  dataDir: string;
  store: DesignJobsDeps["store"] & Pick<Store, "appendMessage" | "patchMessage" | "onChange">;
  broadcast(frame: DesignFrame): void;
  cardsOf(designId: string): ReadonlyArray<{ threadId: string; message: Message }>;
  stopped(threadId: string, turnId: string | undefined): boolean;
  keepsDesigns(botId: string): boolean;
  leftWorking: ReadonlyArray<{ threadId: string; message: Message }>;
}

export function createDesigns(deps: DesignHostDeps) {
  const designs = new DesignStore(join(deps.dataDir, "designs"));
  const { broadcast } = deps;
  const jobs = new DesignJobs({ store: deps.store, busy: deps.busy, hasWorkLeft: deps.hasWorkLeft, ended: (job) => cards.end(job) });
  const cards = new DesignCards({
    store: designs, pictureOf, cardsOf: deps.cardsOf, jobOf: (botId, threadId) => jobs.openedOrNew(botId, threadId),
    jobEnded: createListPictures({ store: designs, pictureOf, ready: (botId, design) => broadcast({ kind: "design.changed", botId, design }) }),
    append: (threadId, message) => deps.store.appendMessage(threadId, { role: "bot", kind: "design", ...message }).id,
    patch: (threadId, messageId, message) => void deps.store.patchMessage(threadId, messageId, message),
  });
  cards.stopLeftWorking(deps.leftWorking);
  deps.store.onChange((change) => {
    if (change.type === "bot.deleted" && change.botId && !deps.keepsDesigns(change.botId)) designs.removeBot(change.botId);
  });
  return {
    picks: createPicks(designs),
    onEvent(event: RuntimeEvent): void {
      if (event.type !== "turn.completed" || event.subagentId) return;
      jobs.turnEnded(event.threadId, event.ok && !deps.stopped(event.threadId, event.turnId) ? "done" : "stopped");
    },
    ...createDesignRoutes({ store: designs, writer: createDesignWriter({ store: designs, cards, broadcast }), otherBots: createOtherBots({ ...deps, designs }), views: createViews(deps), bot: (id) => deps.store.bot(id), otherDeviceOf: deps.otherDeviceOf, chat: deps.chat, fromOutside: deps.fromOutside, decided: deps.decided }),
  };
}
