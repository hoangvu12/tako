import { CardRefusal, type CardBase, type CardKind, type CardShape } from "../../../packages/shared/cards/card.ts";
import { guardedGet, type Fetched, type RequestOptions } from "../link-preview/net.ts";

export const FILL_LIMIT_MS = 10_000;

export interface FillHelp {
  /** One GET through public addresses only. After the time limit it answers `{ ok: false, reason: "network" }`. */
  get(url: URL, options: Omit<RequestOptions, "signal">): Promise<Fetched>;
  /** Ends at the time limit; hand it to anything else that waits. */
  signal: AbortSignal;
}

/** Turns what the bot asked for into the card. What could not be read stays absent; throws a CardRefusal when nothing is
 * left to show. */
export type Fill<Card, Asked> = (asked: Asked, help: FillHelp) => Promise<Card>;

export type MadeCard<Card> = { ok: true; card: Card; text: string } | { ok: false; error: string };
export type CardMaker<Card> = (fields: unknown) => Promise<MadeCard<Card>>;

/** A kind the app fills itself. */
export function filledCard<Card extends CardBase<CardKind>, Asked>(shape: CardShape<Card, Asked>, fill: Fill<Card, Asked>, limitMs = FILL_LIMIT_MS): CardMaker<Card> {
  return async (fields) => {
    if (fields === undefined || fields === null) return { ok: false, error: shape.fields };
    try {
      const asked = shape.parse(fields, Date.now());
      const signal = AbortSignal.timeout(limitMs);
      const card = await fill(asked, { signal, get: (url, options) => guardedGet(url, { ...options, signal }) });
      return { ok: true, card, text: shape.text(card) };
    } catch (error) {
      if (!(error instanceof CardRefusal)) throw error;
      return { ok: false, error: `${error.message} ${shape.fields}` };
    }
  };
}

/** A kind the bot gives whole. */
export const givenCard = <Card extends CardBase<CardKind>>(shape: CardShape<Card>): CardMaker<Card> => filledCard(shape, async (card) => card);
