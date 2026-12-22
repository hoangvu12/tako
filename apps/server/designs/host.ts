import { join } from "node:path";
import type { RuntimeEvent } from "../contracts.ts";
import { createDesignRoutes, type DesignRouteDeps } from "../routes/designs.ts";
import type { Message, Store } from "../store.ts";
import { DesignCards } from "./cards.ts";
import { createDraw } from "./draw.ts";
import { pictureOf } from "./picture.ts";
import { DesignStore } from "./store.ts";

export interface DesignHostDeps extends Pick<DesignRouteDeps, "chat" | "fromOutside"> {
  dataDir: string;
  store: Pick<Store, "bot" | "appendMessage" | "patchMessage" | "onChange">;
  busy(botId: string, threadId: string): boolean;
  stopped(threadId: string, turnId: string | undefined): boolean;
  keepsDesigns(botId: string): boolean;
  leftWorking: ReadonlyArray<{ threadId: string; message: Message }>;
}

export function createDesigns(deps: DesignHostDeps) {
  const designs = new DesignStore(join(deps.dataDir, "designs"));
  const cards = new DesignCards({
    store: designs, pictureOf, busy: deps.busy,
    append: (threadId, message) => deps.store.appendMessage(threadId, { role: "bot", kind: "design", ...message }).id,
    patch: (threadId, messageId, message) => void deps.store.patchMessage(threadId, messageId, message),
  });
  cards.stopLeftWorking(deps.leftWorking);
  deps.store.onChange((change) => {
    if (change.type === "bot" && change.botId) cards.stopJobsWithoutTurn(change.botId);
    if (change.type === "bot.deleted" && change.botId && !deps.keepsDesigns(change.botId)) designs.removeBot(change.botId);
  });
  return {
    onEvent(event: RuntimeEvent): void {
      if (event.type !== "turn.completed" || event.subagentId) return;
      cards.end(event.threadId, event.ok && !deps.stopped(event.threadId, event.turnId) ? "done" : "stopped");
    },
    ...createDesignRoutes({ store: designs, draw: createDraw({ store: designs, cards }), bot: (id) => deps.store.bot(id), chat: deps.chat, fromOutside: deps.fromOutside }),
  };
}
