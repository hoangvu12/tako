import { CardRefusal, type CardBase, type CardKind, type CardShape } from "../../../packages/shared/cards/card.ts";
import { guardedGet, type Fetched, type RequestOptions } from "../link-preview/net.ts";

const FILL_LIMIT_MS = 10_000;

export interface FillHelp {
  get(url: URL, options: Omit<RequestOptions, "signal">): Promise<Fetched>;
}

export type Fill<Card, Asked> = (asked: Asked, help: FillHelp) => Promise<Card>;

export type MadeCard<Card> = { ok: true; card: Card; text: string } | { ok: false; error: string };
export type CardMaker<Card> = (fields: unknown) => Promise<MadeCard<Card>>;

export function cardFilledByApp<Card extends CardBase<CardKind>, Asked>(shape: CardShape<Card, Asked>, fill: Fill<Card, Asked>): CardMaker<Card> {
  return async (fields) => {
    if (fields === undefined || fields === null) return { ok: false, error: shape.fieldsHelp };
    try {
      const asked = shape.parse(fields, Date.now());
      const limit = new AbortController();
      const tookTooLong = new Promise<never>((_, reject) => {
        limit.signal.addEventListener("abort", () => reject(new CardRefusal("What this card needs took too long to read. Try once more, or answer in text.")));
      });
      const stop = setTimeout(() => limit.abort(), FILL_LIMIT_MS);
      const filling = fill(asked, { get: (url, options) => guardedGet(url, { ...options, signal: limit.signal }) });
      filling.catch(() => {});
      const card = await Promise.race([filling, tookTooLong]).finally(() => clearTimeout(stop));
      return { ok: true, card, text: shape.text(card) };
    } catch (error) {
      if (!(error instanceof CardRefusal)) throw error;
      return { ok: false, error: `${error.message} ${shape.fieldsHelp}` };
    }
  };
}

export const cardGivenByBot = <Card extends CardBase<CardKind>>(shape: CardShape<Card>): CardMaker<Card> => cardFilledByApp(shape, async (card) => card);
