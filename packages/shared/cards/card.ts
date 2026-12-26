export const CARD_KINDS = ["links", "x", "shopping", "places", "hotels", "flights", "cars", "weather", "events"] as const;
export type CardKind = (typeof CARD_KINDS)[number];
export const isCardKind = (value: unknown): value is CardKind => (CARD_KINDS as readonly unknown[]).includes(value);

/** The page a fact was read on, and when (milliseconds since 1970). */
export interface Source { name: string; url: string; readAt: number }

export type Sourced<Fact> = Fact & { source: Source };

export const siteOf = (url: string): string => new URL(url).hostname.replace(/^www\./, "");

export interface Money { amount: number; /** ISO 4217, for example USD. */ currency: string }
export interface Rating { /** Out of 5. */ value: number; count?: number }

export interface CardBase<Kind extends CardKind> { kind: Kind; v: 1; /** Milliseconds since 1970. */ sentAt: number }

export interface CardShape<Card extends CardBase<CardKind>, Asked = Card> {
  fieldsHelp: string;
  parse(fields: unknown, now: number): Asked;
  text(card: Card): string;
}

export class CardRefusal extends Error {}
