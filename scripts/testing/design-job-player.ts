import { setTimeout as delay } from "node:timers/promises";
import { DesignCards, type DesignCardDeps } from "../../apps/server/designs/cards.ts";
import type { DesignJob as ServerJob } from "../../apps/server/designs/jobs.ts";
import { pictureOf } from "../../apps/server/designs/picture.ts";
import { summaryOf } from "../../apps/server/designs/store.ts";
import type { DesignCardPayload } from "../../packages/shared/design/card.ts";
import { DESIGN_ID } from "./chat-gallery/design-samples.ts";
import type { DesignsApp } from "./designs-app.ts";
import { stepsOf, type DesignJob, type JobWorker } from "./design-jobs.ts";

export const HELPER_THREADS = { "helper 1": "helper-thread-1", "helper 2": "helper-thread-2" };

export interface PlayedJob {
  cardId: string;
  next(): Promise<boolean>;
  end(how: DesignCardPayload["state"] & ("done" | "stopped")): void;
  playAll(rate?: number): Promise<void>;
}

export async function addHelpers(app: DesignsApp): Promise<void> {
  const bot = await app.evaluate(`fetch("/api/bots").then((answer) => answer.json()).then(({ bots }) => bots.find(({ id }) => id === ${JSON.stringify(app.bot.id)}))`);
  const helpers = Object.entries(HELPER_THREADS).map(([title, threadId], place) => ({ threadId, title, createdAt: Date.now() + place, busy: true, openedBy: { botId: bot.id, name: bot.name, threadId: bot.threadId, kind: "work", at: Date.now() } }));
  await app.send({ kind: "bot", bot: { ...bot, tasks: [...bot.tasks ?? [], ...helpers] } });
}

export function startJob(app: DesignsApp, job: DesignJob, cardId: string): PlayedJob {
  const { bot, page } = app;
  const send = async (frame: object) => { if (app.page === page) await app.send(frame); };
  const threadOf = (worker: JobWorker) => (worker === "bot" ? bot.threadId : HELPER_THREADS[worker]);
  const isFirst = job.design.id === DESIGN_ID;
  const serve = (design: typeof job.design) => { if (isFirst) app.design = design; else app.moreDesigns.set(design.id, design); };
  serve(job.design);
  const serverJob: ServerJob = { chat: bot.threadId, askedIn: undefined, botId: bot.id, drawing: new Set(), endsAs: "done" };
  let said: Promise<object> = Promise.resolve({});
  const deps: DesignCardDeps = {
    store: {
      design: (_botId, id) => (isFirst ? app.design : app.moreDesigns.get(id) ?? null),
      savePicture: (_botId, file, bytes) => { app.pictures.set(file, Buffer.from(bytes)); },
      dropPicture: (_botId, file) => { app.pictures.delete(file); },
    },
    jobOf: () => serverJob,
    append(_threadId, message) {
      said = app.say(cardId, { kind: "design", role: "bot", ...message });
      return cardId;
    },
    patch(threadId, _messageId, message) { said = said.then(async (before) => { await send({ kind: "message.patch", threadId, message: { ...before, ...message } }); return { ...before, ...message }; }); },
    cardsOf: () => [],
    jobEnded: () => undefined,
    pictureOf,
  };
  const cards = new DesignCards(deps);
  const steps = stepsOf(job);
  let done = 0;

  async function next(): Promise<boolean> {
    const { block, looksFor } = steps[done++]!;
    if (block) {
      const { by, design, change, touched } = block;
      serve(design);
      await app.send({ kind: "design.changed", botId: bot.id, design: summaryOf(design), change, by: { threadId: threadOf(by) } });
      cards.drew(threadOf(by), bot.id, { id: design.id, name: design.name, revision: design.revision, design: new Uint8Array(), touched, live: change, screens: design.screens.map((id) => ({ id, name: design.nodes[id]!.name ?? id })) });
      await said;
    }
    if (looksFor) {
      const call = { threadId: bot.threadId, itemId: `look-${done}`, turnId: "turn", itemType: "tool" };
      await app.send({ kind: "runtime", event: { type: "item.started", title: "mcp__agents__read_design", ...call } });
      void delay(looksFor).then(() => send({ kind: "runtime", event: { type: "item.completed", ok: true, ...call } }));
    }
    return done < steps.length;
  }
  return {
    cardId,
    next,
    end(how) {
      serverJob.endsAs = how;
      cards.end(serverJob);
    },
    async playAll(rate = 1) {
      const began = Date.now() - (steps[done - 1]?.at ?? 0) / rate;
      for (const { at } of steps.slice(done)) {
        await delay(Math.max(0, began + at / rate - Date.now()));
        await next();
      }
      await delay(500 / rate);
      this.end("done");
    },
  };
}
