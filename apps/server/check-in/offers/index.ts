import { z } from "zod";

import {
  JOB_OFFER_ACTION_CHARS, JOB_OFFER_ICONS, JOB_OFFER_START_MS, MAX_JOB_OFFERS,
  type JobOffer, type JobOfferIcon, type JobOfferInput, type JobOfferState,
} from "../../../../packages/shared/check-in.ts";
import type { RuntimeEvent } from "../../contracts.ts";
import type { WireMessage as Message } from "../../../../packages/shared/wire.ts";
import { readSavedStateOrEmpty, writeFileAtomic } from "../../atomic.ts";
import type { Store } from "../../store.ts";

const BUSY_RETRY_MS = 1_000;
const TITLE_CHARS = 120;
const REASON_CHARS = 240;
const INSTRUCTION_CHARS = 8_000;

const waitingSchema = z.object({ threadId: z.string(), messageId: z.string(), offerId: z.string() });
const savedSchema = z.object({
  instructions: z.record(z.string(), z.record(z.string(), z.string())),
  waiting: z.array(waitingSchema),
});
type Saved = z.infer<typeof savedSchema>;
type Waiting = z.infer<typeof waitingSchema>;

export interface JobOffersDeps {
  file: string;
  store: Pick<Store, "appendMessage" | "patchMessage" | "messagesFor" | "bot" | "botByThread">;
  chatFree(botId: string, threadId: string): boolean;
  startJob(botId: string, threadId: string, job: { title: string; note: string }, engineRefused: () => void): Promise<unknown>;
  onAnswered(threadId: string, title: string, press: "start" | "skip"): void;
  later?: (run: () => void, ms: number) => void;
}

export type JobOfferPress = { offer: JobOffer } | { refused: "unknown" | "started" };

const clipped = (value: unknown, max: number): string => (typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max).trim() : "");

function publicHttps(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  let url: URL;
  try { url = new URL(value); } catch { return undefined; }
  const host = url.hostname;
  const local = host === "localhost" || host.endsWith(".local") || host.endsWith(".internal") || !host.includes(".") || /^[\d.]+$/.test(host) || host.includes(":");
  return url.protocol === "https:" && !local ? url.href : undefined;
}

export function readJobOffers(inputs: readonly JobOfferInput[]): Array<{ offer: JobOffer; instructions: string }> {
  return inputs.slice(0, MAX_JOB_OFFERS).flatMap((input, index) => {
    const title = clipped(input.title, TITLE_CHARS);
    const reason = clipped(input.reason, REASON_CHARS);
    const instructions = typeof input.instructions === "string" ? input.instructions.trim().slice(0, INSTRUCTION_CHARS) : "";
    if (!title || !reason || !instructions) return [];
    const action = clipped(input.action, JOB_OFFER_ACTION_CHARS);
    const icon = JOB_OFFER_ICONS.find((known): known is JobOfferIcon => known === input.icon);
    const siteUrl = publicHttps(input.siteUrl);
    return [{
      instructions,
      offer: {
        id: `offer-${index + 1}`, state: "open" as const, title, reason,
        ...(action && action.toLowerCase() !== "skip" ? { action } : {}),
        ...(icon ? { icon } : {}),
        ...(siteUrl ? { siteUrl } : {}),
      },
    }];
  });
}

export function jobNote(offer: Pick<JobOffer, "title" | "action">, instructions: string): string {
  return `The person pressed "${offer.action ?? "Start"}" on the job you offered them: "${offer.title}". Do it now, with what you wrote for yourself when you offered it:\n\n${instructions}`;
}

export function createJobOffers(deps: JobOffersDeps) {
  const later = deps.later ?? ((run: () => void, ms: number) => { setTimeout(run, ms).unref?.(); });
  const saved: Saved = readSavedStateOrEmpty(deps.file, savedSchema, { instructions: {}, waiting: [] });
  const save = () => writeFileAtomic(deps.file, JSON.stringify(saved));
  const handedOver = new Map<string, Waiting>();

  const find = (threadId: string, messageId: string, offerId: string) => {
    const message = deps.store.messagesFor(threadId).find((one) => one.id === messageId);
    const offer = message?.card?.jobOffer?.offers.find((one) => one.id === offerId);
    return message?.card?.jobOffer && offer ? { card: message.card, offers: message.card.jobOffer.offers, offer } : null;
  };

  function set(at: Waiting, state: JobOfferState, notStarted = false): JobOffer | null {
    const found = find(at.threadId, at.messageId, at.offerId);
    if (!found) return null;
    const { notStarted: _was, ...rest } = found.offer;
    const next: JobOffer = { ...rest, state, ...(notStarted ? { notStarted: true as const } : {}) };
    deps.store.patchMessage(at.threadId, at.messageId, {
      card: { ...found.card, jobOffer: { offers: found.offers.map((one) => (one.id === at.offerId ? next : one)) } },
    });
    return next;
  }

  function leave(at: Waiting): boolean {
    const index = saved.waiting.indexOf(at);
    if (index < 0) return false;
    saved.waiting.splice(index, 1);
    if (handedOver.get(at.threadId) === at) handedOver.delete(at.threadId);
    return true;
  }
  function didNotStart(at: Waiting): void {
    if (!leave(at)) return;
    save();
    set(at, "open", true);
    later(() => begin(at.threadId), 0);
  }
  function began(at: Waiting): void {
    if (!leave(at)) return;
    const ofMessage = saved.instructions[at.messageId];
    if (ofMessage) {
      delete ofMessage[at.offerId];
      if (!Object.keys(ofMessage).length) delete saved.instructions[at.messageId];
    }
    save();
    later(() => begin(at.threadId), 0);
  }

  function begin(threadId: string): void {
    if (handedOver.has(threadId)) return;
    const at = saved.waiting.find((one) => one.threadId === threadId);
    if (!at) return;
    const found = find(at.threadId, at.messageId, at.offerId);
    const instructions = saved.instructions[at.messageId]?.[at.offerId];
    const botId = deps.store.botByThread(threadId)?.id;
    if (!found || !instructions || !botId) return didNotStart(at);
    if (!deps.chatFree(botId, threadId)) return later(() => begin(threadId), BUSY_RETRY_MS);
    handedOver.set(threadId, at);
    later(() => didNotStart(at), JOB_OFFER_START_MS);
    new Promise((resolve) => resolve(deps.startJob(botId, threadId, { title: found.offer.title, note: jobNote(found.offer, instructions) }, () => didNotStart(at))))
      .catch(() => didNotStart(at));
  }

  while (saved.waiting.length) didNotStart(saved.waiting[0]!);

  return {
    post(botId: string, threadId: string, inputs: JobOfferInput[]): Message | null {
      const read = readJobOffers(inputs);
      const first = read[0];
      if (!first) return null;
      const bot = deps.store.bot(botId);
      const message = deps.store.appendMessage(threadId, {
        role: "bot", kind: "options",
        ...(bot ? { from: { botId: bot.id, name: bot.name, color: bot.color } } : {}),
        card: { title: first.offer.title, subtitle: first.offer.reason, options: [], jobOffer: { offers: read.map(({ offer }) => offer) } },
      });
      saved.instructions[message.id] = Object.fromEntries(read.map(({ offer, instructions }) => [offer.id, instructions]));
      save();
      return message;
    },

    start(threadId: string, messageId: string, offerId: string): JobOfferPress {
      const at = { threadId, messageId, offerId };
      const found = find(threadId, messageId, offerId);
      if (!found) return { refused: "unknown" };
      if (found.offer.state === "started") return { refused: "started" };
      saved.waiting.push(at);
      save();
      const offer = set(at, "started")!;
      deps.onAnswered(threadId, offer.title, "start");
      begin(threadId);
      return { offer };
    },

    skip(threadId: string, messageId: string, offerId: string): JobOfferPress {
      const found = find(threadId, messageId, offerId);
      if (!found) return { refused: "unknown" };
      if (found.offer.state === "started") return { refused: "started" };
      const offer = set({ threadId, messageId, offerId }, "skipped")!;
      deps.onAnswered(threadId, offer.title, "skip");
      return { offer };
    },

    onEvent(event: RuntimeEvent): void {
      const at = handedOver.get(event.threadId);
      if (at && event.type === "turn.started") began(at);
    },
  };
}

export type JobOffers = ReturnType<typeof createJobOffers>;
