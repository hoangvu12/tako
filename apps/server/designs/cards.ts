import type { DesignCardPayload } from "../../../packages/shared/design/card.ts";
import type { Message } from "../store.ts";
import type { BlockChange } from "./block.ts";
import type { pictureOf } from "./picture.ts";
import type { DesignStore } from "./store.ts";

const CARD_SIDE_IN_CHAT = 800;

export const jobOf = (threadId: string): string => threadId;

export const designCardText = ({ name, screens }: DesignCardPayload): string =>
  `[Design] ${name}${screens.length ? `: ${screens.map((screen) => screen.name).join(", ")}` : ""}`;

interface Card {
  threadId: string;
  messageId: string;
  payload: DesignCardPayload;
  touched: Set<string>;
}

export interface DesignCardDeps {
  store: Pick<DesignStore, "design" | "savePicture" | "dropPicture">;
  append(threadId: string, message: Pick<Message, "text" | "design">): string;
  patch(threadId: string, messageId: string, message: Pick<Message, "text" | "design">): void;
  cardsOf(designId: string): ReadonlyArray<{ threadId: string; message: Message }>;
  busy(botId: string, threadId: string): boolean;
  jobEnded(botId: string, designId: string): void;
  pictureOf: typeof pictureOf;
}

const pictureFile = (card: Card) => `${card.messageId}-${card.payload.revision}.png`;

export class DesignCards {
  readonly #deps: DesignCardDeps;
  readonly #jobs = new Map<string, Map<string, Card>>();
  readonly #drawing = new Map<string, Card>();

  constructor(deps: DesignCardDeps) {
    this.#deps = deps;
  }

  drew(threadId: string, botId: string, design: { id: string; name: string; revision: number } & BlockChange): { messageId: string; added: boolean } {
    const job = this.#jobs.get(jobOf(threadId)) ?? new Map<string, Card>();
    this.#jobs.set(jobOf(threadId), job);
    const known = job.get(design.id);
    const touched = new Set([...known?.touched ?? [], ...design.touched]);
    const payload: DesignCardPayload = {
      v: 1, botId, designId: design.id, name: design.name, revision: design.revision,
      screens: design.screens.filter((screen) => touched.has(screen.id)), state: "working",
      ...(known?.payload.picture ? { picture: known.payload.picture } : {}),
    };
    let card = known;
    if (card) {
      card.touched = touched;
      this.#patch(card, payload);
    } else {
      card = { threadId, messageId: this.#deps.append(threadId, { text: designCardText(payload), design: payload }), payload, touched };
      job.set(design.id, card);
    }
    void this.#draw(card);
    if (!this.#deps.busy(botId, threadId)) this.end(threadId, "done");
    return { messageId: card.messageId, added: !known };
  }

  end(threadId: string, state: "done" | "stopped"): void {
    const job = this.#jobs.get(jobOf(threadId));
    this.#jobs.delete(jobOf(threadId));
    for (const card of job?.values() ?? []) {
      this.#patch(card, { ...card.payload, state });
      this.#deps.jobEnded(card.payload.botId, card.payload.designId);
    }
  }

  rename(designId: string, name: string): void {
    const open = [...this.#drawing.values(), ...[...this.#jobs.values()].flatMap((job) => [...job.values()])];
    for (const { threadId, message } of this.#deps.cardsOf(designId)) {
      const card = open.find((one) => one.messageId === message.id) ?? { threadId, messageId: message.id, payload: message.design!, touched: new Set() };
      if (card.payload.name !== name) this.#patch(card, { ...card.payload, name });
    }
  }

  stopJobsWithoutTurn(botId: string): void {
    for (const job of this.#jobs.values()) {
      for (const { threadId, payload } of job.values()) if (payload.botId === botId && !this.#deps.busy(botId, threadId)) this.end(threadId, "stopped");
    }
  }

  stopLeftWorking(rows: ReadonlyArray<{ threadId: string; message: Message }>): void {
    for (const { threadId, message } of rows) {
      const payload: DesignCardPayload = { ...message.design!, state: "stopped" };
      const card: Card = { threadId, messageId: message.id, payload, touched: new Set() };
      this.#patch(card, payload);
      void this.#draw(card);
      this.#deps.jobEnded(payload.botId, payload.designId);
    }
  }

  #patch(card: Card, payload: DesignCardPayload): void {
    card.payload = payload;
    this.#deps.patch(card.threadId, card.messageId, { text: designCardText(payload), design: payload });
  }

  async #draw(card: Card): Promise<void> {
    if (this.#drawing.has(card.messageId)) return;
    this.#drawing.set(card.messageId, card);
    try {
      while (card.payload.picture?.file !== pictureFile(card)) {
        const file = pictureFile(card);
        const { botId, designId, screens, picture: before } = card.payload;
        const design = this.#deps.store.design(botId, designId);
        if (!design) return;
        let picture: DesignCardPayload["picture"];
        if (screens.length) {
          const { bytes, w, h } = await this.#deps.pictureOf(design, { screens: screens.map((screen) => screen.id), maxSide: 2 * CARD_SIDE_IN_CHAT });
          this.#deps.store.savePicture(botId, file, bytes);
          picture = { file, w, h };
        }
        this.#patch(card, { ...card.payload, picture });
        if (before) this.#deps.store.dropPicture(botId, before.file);
        if (!picture) return;
      }
    } catch (error) {
      console.warn(`designs: no picture for the card ${card.messageId}: ${(error as Error).message}`);
    } finally {
      this.#drawing.delete(card.messageId);
    }
  }
}
