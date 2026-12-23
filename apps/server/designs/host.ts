import { join } from "node:path";
import type { DesignFrame } from "../../../packages/shared/design/live.ts";
import type { RuntimeEvent } from "../contracts.ts";
import { createDesignRoutes, type DesignRouteDeps } from "../routes/designs.ts";
import { PASS, type RouteHandler } from "../routes/table.ts";
import type { Message, Store } from "../store.ts";
import { createBlockMedia } from "./block-media.ts";
import { DesignCards } from "./cards.ts";
import { createDownloads } from "./export/downloads.ts";
import { createExporter, exportsFolder } from "./export/exporter.ts";
import { createExportRoute } from "./export/route.ts";
import { createFilesRoute } from "./files-route.ts";
import { createHelpersElsewhere, type HelpersElsewhereDeps } from "./helpers-elsewhere.ts";
import { DesignJobs, type DesignJobsDeps } from "./jobs.ts";
import { KeptFiles } from "./kept-files.ts";
import { createListPictures } from "./list-pictures.ts";
import { createOtherBots, type OtherBotsDeps } from "./other-bots.ts";
import { createPassedOn, type PassedOnDeps } from "./passed-on.ts";
import { createPicks } from "./picks.ts";
import { imageLook, pictureOf as drawPicture } from "./picture.ts";
import { DesignStore } from "./store.ts";
import { createTidying } from "./tidy.ts";
import { createViews } from "./views.ts";
import { createDesignWriter } from "./writer.ts";

export interface DesignHostDeps extends Pick<DesignRouteDeps, "fromOutside" | "decided">, Pick<DesignJobsDeps, "busy" | "hasWorkLeft">, Omit<OtherBotsDeps, "designs">, Omit<PassedOnDeps, "helpers" | "act">, HelpersElsewhereDeps {
  dataDir: string;
  store: DesignJobsDeps["store"] & Pick<Store, "ownBot" | "appendMessage" | "patchMessage" | "onChange">;
  broadcast(frame: DesignFrame): void;
  cardsOf(of: "designId" | "botId", id: string): ReadonlyArray<{ threadId: string; message: Message }>;
  stopped(threadId: string, turnId: string | undefined): boolean;
  keepsDesigns(botId: string): boolean;
  leftWorking: ReadonlyArray<{ threadId: string; message: Message }>;
}

export function createDesigns(deps: DesignHostDeps) {
  const dir = join(deps.dataDir, "designs");
  const designs = new DesignStore(dir), files = new KeptFiles(dir);
  const media = createBlockMedia({ files, imageLook });
  const { during } = deps;
  const tidying = createTidying({ store: designs, files, during });
  const pictureOf: typeof drawPicture = (design, options) => drawPicture(design, { ...options, folder: files.folder(design.botId) });
  const broadcast: DesignHostDeps["broadcast"] = (frame) => {
    tidying.plan(frame.botId);
    deps.broadcast(frame);
  };
  const helpers = createHelpersElsewhere(deps);
  const jobs = new DesignJobs({ store: deps.store, helpers, busy: deps.busy, hasWorkLeft: deps.hasWorkLeft, during, ended: (job) => cards.end(job) });
  const cards = new DesignCards({
    store: designs, pictureOf, during, cardsOf: (designId) => deps.cardsOf("designId", designId), jobOf: (botId, threadId) => jobs.openedOrNew(botId, threadId),
    jobEnded: createListPictures({ store: designs, pictureOf, during, ready: (botId, design) => broadcast({ kind: "design.changed", botId, design }) }),
    append: (threadId, message) => deps.store.appendMessage(threadId, { role: "bot", kind: "design", ...message }).id,
    patch: (threadId, messageId, message) => void deps.store.patchMessage(threadId, messageId, message),
  });
  cards.stopLeftWorking(deps.leftWorking);
  deps.store.onChange((change) => {
    if (change.type === "bot.deleted" && change.botId && !deps.keepsDesigns(change.botId)) designs.removeBot(change.botId);
  });
  const bot = (id: string) => deps.store.bot(id);
  const writer = createDesignWriter({
    store: designs, cards, files, broadcast,
    media: { copy(botId, ...rest) { tidying.plan(botId); return media.copy(botId, ...rest); } },
  });
  const exporter = createExporter(dir);
  const passedOn = createPassedOn({ ...deps, helpers, act: (call) => act(call) });
  const { act, internal, routes } = createDesignRoutes({
    store: designs, writer, bot, exporter, otherBots: createOtherBots({ ...deps, designs }), passOn: passedOn.passOn,
    views: createViews({ dir, fileUnlessSeen: (caller, png) => (deps.ownsChat(caller.botId, caller.threadId) ? deps.fileUnlessSeen(caller, png) : null) }), otherDeviceOf: deps.otherDeviceOf, ownsChat: deps.ownsChat, fromOutside: deps.fromOutside, decided: deps.decided,
  });
  const filesRoute = createFilesRoute({ files, bot });
  const exportRoute = createExportRoute({ designOf: (botId, designId) => (bot(botId) ? designs.design(botId, designId) : null), downloads: createDownloads(exporter, exportsFolder(dir)) });
  return {
    picks: createPicks(designs),
    internal,
    routes: (async (ctx) => (await filesRoute(ctx) === PASS && await exportRoute(ctx) === PASS ? routes(ctx) : undefined)) satisfies RouteHandler,
    onEvent(event: RuntimeEvent): void {
      if (event.type !== "turn.completed" || event.subagentId) return;
      jobs.turnEnded(event.threadId, event.ok && !deps.stopped(event.threadId, event.turnId) ? "done" : "stopped");
    },
    serveOtherDevices(): void {
      helpers.serve();
      passedOn.serve();
    },
    handOverCards: (fromBotId: string, toBotId: string): void => cards.handOver(deps.cardsOf("botId", fromBotId), toBotId),
  };
}
