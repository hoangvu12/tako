export const CARD_KINDS = ["links", "x", "shopping", "places", "dining", "hotels", "flights", "cars", "weather", "events"] as const;
export type CardKind = (typeof CARD_KINDS)[number];
export const isCardKind = (value: unknown): value is CardKind => (CARD_KINDS as readonly unknown[]).includes(value);

/** The page a fact was read on, and when (milliseconds since 1970). */
export interface Source { name: string; url: string; readAt: number }

/** A price, rating or count: it is never kept without its source. */
export type Sourced<Fact> = Fact & { source: Source };

export interface Money { amount: number; /** ISO 4217, for example USD. */ currency: string }
export interface Rating { /** Out of 5. */ value: number; count?: number }

export interface CardBase<Kind extends CardKind> { kind: Kind; v: 1; /** Milliseconds since 1970. */ sentAt: number }

/** One kind of card as the server and every client share it. `Asked` is what a bot's call gives; for a kind the app
 * fills itself it differs from the card. */
export interface CardShape<Card extends CardBase<CardKind>, Asked = Card> {
  /** The call's fields in words, sent back to a bot whose call was refused. */
  fields: string;
  /** Throws a CardRefusal naming the field that is wrong or missing. */
  parse(fields: unknown, now: number): Asked;
  /** The card as plain text, for previews, notifications, chat apps and clients that cannot draw it. */
  text(card: Card): string;
}

/** Why a card was not shown, in words the bot can act on. */
export class CardRefusal extends Error {}

export function notYet<Card extends CardBase<CardKind>>(kind: Card["kind"]): CardShape<Card> {
  return {
    fields: `The ${kind} kind is not available yet. Answer in text.`,
    parse: () => { throw new CardRefusal(`${kind}: nothing was shown.`); },
    text: () => "",
  };
}
