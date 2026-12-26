import { activeLocale } from "@/lib/i18n";
import type { FlightOffer, FlightsCard } from "../../../../../../packages/shared/cards/flights";
import { moneyText } from "../../../../../../packages/shared/cards/read";
import { arePricesOld, REFRESH_ROOM } from "../travel/prices";
import type { CardLayout, CardSize } from "../view";

export interface FlightsLayout extends CardLayout {
  form: "results" | "single";
  narrow: boolean;
  marked: boolean;
  pricesOld: boolean;
}

const WIDEST = 560;
const NARROW_UNDER = 400;
const MARKED_FROM = 300;
export const FIRST_SHOWN = 3;
export const MORE_ADDS = 5;
export const HEADER = 62;
export const TABS = 62;
export const NO_TABS = 8;
export const ROW = { height: 70, narrowHeight: 90, gap: 4 };
export const MORE = 44;
const UNDER_ROWS = 16;
const SOURCE_LINE = 16;
export const FOOTER = { height: 74, narrowHeight: 82 + SOURCE_LINE };
export const SINGLE = { leg: 75, total: 67, changed: 18, fare: 67, footer: 60 };

export const singleTotalHeight = ({ previousTotal }: FlightsCard, narrow: boolean): number => SINGLE.total + (previousTotal ? SINGLE.changed : 0) + (narrow ? SOURCE_LINE : 0);

export const totalText = ({ total }: FlightOffer): string => moneyText(total, activeLocale());

export const offersOf = (card: FlightsCard, tab: number): FlightOffer[] =>
  card.tabs ? card.tabs[tab]!.offerIds.map((id) => card.offers.find((offer) => offer.id === id)!) : card.offers;

export const hasFareRow = ({ fare, bags, changes, refunds }: FlightOffer): boolean => [fare, bags, changes, refunds].some((fact) => fact !== undefined);

export const size: CardSize<"flights", FlightsLayout> = (card, room) => {
  const width = Math.min(WIDEST, room);
  const narrow = width < NARROW_UNDER;
  const pricesOld = arePricesOld([...card.offers, ...(card.returns ?? [])].map(({ total }) => total));
  const below = pricesOld ? REFRESH_ROOM : 0;
  if (card.single) {
    const [offer] = card.offers;
    return { form: "single", narrow, marked: width >= MARKED_FROM, pricesOld, width, height: HEADER + SINGLE.leg + singleTotalHeight(card, narrow) + (hasFareRow(offer!) ? SINGLE.fare : 0) + SINGLE.footer + below };
  }
  const listed = offersOf(card, 0).length;
  const rows = Math.min(FIRST_SHOWN, listed);
  const rowHeight = narrow ? ROW.narrowHeight : ROW.height;
  return {
    form: "results", narrow, marked: width >= MARKED_FROM, pricesOld, width,
    height: HEADER + (card.tabs ? TABS : NO_TABS) + rows * rowHeight + (rows - 1) * ROW.gap + (listed > rows ? ROW.gap + MORE : 0) + UNDER_ROWS + (narrow ? FOOTER.narrowHeight : FOOTER.height) + below,
  };
};
