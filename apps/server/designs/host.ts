import { join } from "node:path";
import type { DesignFrame } from "../../../packages/shared/design/live.ts";
import type { RuntimeEvent } from "../contracts.ts";
import { createDesignRoutes, type DesignRouteDeps } from "../routes/designs.ts";
import { PASS, type RouteHandler } from "../routes/table.ts";
import type { Message, Store } from "../store.ts";
import { createBlockMedia } from "./block-media.ts";
import { DesignCards } from "./cards.ts";
import { createFilesRoute } from "./files-route.ts";
import { KeptFiles } from "./kept-files.ts";
import { createListPictures } from "./list-pictures.ts";
import { imageLook, pictureOf as drawPicture } from "./picture.ts";
import { DesignStore } from "./store.ts";
import { createTidying } from "./tidy.ts";
import { createDesignWriter } from "./writer.ts";

export interface DesignHostDeps extends Pick<DesignRouteDeps, "chat" | "fromOutside" | "decided"> {
  dataDir: string;
  store: Pick<Store, "bot" | "appendMessage" | "patchMessage" | "onChange">;
  broadcast(frame: DesignFrame): void;
  cardsOf(designId: string): ReadonlyArray<{ threadId: string; message: Message }>;
  busy(botId: string, threadId: string): boolean;
  stopped(threadId: string, turnId: string | undefined): boolean;
  keepsDesigns(botId: string): boolean;
  leftWorking: ReadonlyArray<{ threadId: string; message: Message }>;
}

export function createDesigns(deps: DesignHostDeps) {
  const dir = join(deps.dataDir, "designs");
  const designs = new DesignStore(dir), files = new KeptFiles(dir);
  const media = createBlockMedia({ files, imageLook });
  const tidying = createTidying({ store: designs, files });
  const pictureOf: typeof drawPicture = (design, options) => drawPicture(design, { ...options, folder: files.folder(design.botId) });
  const broadcast: DesignHostDeps["broadcast"] = (frame) => {
    tidying.plan(frame.botId);
    deps.broadcast(frame);
  };
  const cards = new DesignCards({
    store: designs, pictureOf, busy: deps.busy, cardsOf: deps.cardsOf,
    jobEnded: createListPictures({ store: designs, pictureOf, ready: (botId, design) => broadcast({ kind: "design.changed", botId, design }) }),
    append: (threadId, message) => deps.store.appendMessage(threadId, { role: "bot", kind: "design", ...message }).id,
    patch: (threadId, messageId, message) => void deps.store.patchMessage(threadId, messageId, message),
  });
  cards.stopLeftWorking(deps.leftWorking);
  deps.store.onChange((change) => {
    if (change.type === "bot" && change.botId) cards.stopJobsWithoutTurn(change.botId);
    if (change.type === "bot.deleted" && change.botId && !deps.keepsDesigns(change.botId)) designs.removeBot(change.botId);
  });
  const bot = (id: string) => deps.store.bot(id);
  const writer = createDesignWriter({
    store: designs, cards, files, broadcast,
    media: { copy(botId, ...rest) { tidying.plan(botId); return media.copy(botId, ...rest); } },
  });
  const { internal, routes } = createDesignRoutes({ store: designs, writer, bot, chat: deps.chat, fromOutside: deps.fromOutside, decided: deps.decided });
  const filesRoute = createFilesRoute({ files, bot });
  return {
    internal,
    routes: (async (ctx) => (await filesRoute(ctx) === PASS ? routes(ctx) : undefined)) satisfies RouteHandler,
    onEvent(event: RuntimeEvent): void {
      if (event.type !== "turn.completed" || event.subagentId) return;
      cards.end(event.threadId, event.ok && !deps.stopped(event.threadId, event.turnId) ? "done" : "stopped");
    },
  };
}
