import { cardPictureFile, type DesignCardPayload } from "../../../packages/shared/design/card.ts";
import type { Message } from "../store.ts";
import type { BlockChange } from "./block.ts";
import type { DesignJob } from "./jobs.ts";
import type { pictureOf } from "./picture.ts";
import type { DesignStore } from "./store.ts";

const CARD_SIDE_IN_CHAT = 800;

const designCardText = ({ name, screens }: DesignCardPayload): string =>
  `[Design] ${name}${screens.length ? `: ${screens.map((screen) => screen.name).join(", ")}` : ""}`;

interface Card {
  threadId: string;
  messageId: string;
  payload: DesignCardPayload;
  touched: Set<string>;
}

export interface DesignCardDeps {
  store: Pick<DesignStore, "design" | "savePicture" | "dropPicture">;
  jobOf(botId: string, threadId: string): DesignJob;
  append(threadId: string, message: Pick<Message, "text" | "design">): string;
  patch(threadId: string, messageId: string, message: Pick<Message, "text" | "design">): void;
  cardsOf(designId: string): ReadonlyArray<{ threadId: string; message: Message }>;
  jobEnded(botId: string, designId: string): void;
  during(botId: string, work: () => Promise<void>): Promise<void>;
  pictureOf: typeof pictureOf;
}

const pictureFile = (card: Card) => cardPictureFile(card.messageId, card.payload.revision);

export class DesignCards {
  readonly #deps: DesignCardDeps;
  readonly #jobs = new Map<DesignJob, Map<string, Card>>();
  readonly #drawing = new Map<string, Card>();

  constructor(deps: DesignCardDeps) {
    this.#deps = deps;
  }

  drew(threadId: string, botId: string, design: { id: string; name: string; revision: number } & BlockChange): { messageId: string; addedHere: boolean } {
    const job = this.#deps.jobOf(botId, threadId);
    const cards = this.#jobs.get(job) ?? new Map<string, Card>();
    this.#jobs.set(job, cards);
    const known = cards.get(design.id);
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
      card = { threadId: job.chat, messageId: this.#deps.append(job.chat, { text: designCardText(payload), design: payload }), payload, touched };
      cards.set(design.id, card);
    }
    void this.#draw(card);
    return { messageId: card.messageId, addedHere: !known && job.chat === threadId };
  }

  end(job: DesignJob): void {
    const cards = this.#jobs.get(job)!;
    this.#jobs.delete(job);
    for (const card of cards.values()) {
      this.#patch(card, { ...card.payload, state: job.endsAs });
      this.#deps.jobEnded(card.payload.botId, card.payload.designId);
    }
  }

  rename(designId: string, name: string): void {
    const open = [...this.#drawing.values(), ...[...this.#jobs.values()].flatMap((cards) => [...cards.values()])];
    for (const { threadId, message } of this.#deps.cardsOf(designId)) {
      const card = open.find((one) => one.messageId === message.id) ?? { threadId, messageId: message.id, payload: message.design!, touched: new Set() };
      if (card.payload.name !== name) this.#patch(card, { ...card.payload, name });
    }
  }

  handOver(cards: ReadonlyArray<{ threadId: string; message: Message }>, toBotId: string): void {
    for (const { threadId, message } of cards) this.#patch({ threadId, messageId: message.id, payload: message.design!, touched: new Set() }, { ...message.design!, botId: toBotId });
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
      await this.#deps.during(card.payload.botId, () => this.#drawLatest(card));
    } catch (error) {
      console.warn(`designs: no picture for the card ${card.messageId}: ${(error as Error).message}`);
    } finally {
      this.#drawing.delete(card.messageId);
    }
  }

  async #drawLatest(card: Card): Promise<void> {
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
  }
}
