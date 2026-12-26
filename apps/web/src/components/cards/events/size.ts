import { activeLocale, t } from "@/lib/i18n";
import type { EventListing, EventsCard } from "../../../../../../packages/shared/cards/events";
import { moneyText } from "../../../../../../packages/shared/cards/read";
import { siteOf } from "../frame/SiteLine";
import type { CardLayout, CardSize } from "../view";

export interface EventsLayout extends CardLayout {
  form: "listings" | "films";
  tile: number;
  picture: number;
  titleLines: 1 | 2;
  lineShown: boolean;
  sellerShown: boolean;
}

const LISTING = { tile: 280, picturePerWidth: 630 / 1200, hairline: 0.5, around: 30, seller: 38 };
const FILM = { tile: 240, posterPerWidth: 1.5, around: 22, lineAbove: 4 };
const LINE = 20;
const LINE_ABOVE = 2;
const TEXT_SIDES = 32;

export function whenText({ date, endDate, time }: EventListing): string | undefined {
  if (!date) return undefined;
  const clock = time && new Intl.DateTimeFormat(activeLocale(), { timeStyle: "short", timeZone: "UTC" }).format(Date.parse(`${date}T${time}:00Z`));
  if (endDate) {
    const days = new Intl.DateTimeFormat(activeLocale(), { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" }).formatRange(Date.parse(date), Date.parse(endDate));
    return clock ? t("cards.events.daysFromTime", { days, time: clock }) : days;
  }
  const day = new Intl.DateTimeFormat(activeLocale(), { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" }).format(Date.parse(date));
  return clock ? `${day}, ${clock}` : day;
}

export const lineText = (listing: EventListing): string | undefined => [whenText(listing), listing.venue].filter(Boolean).join(" · ") || listing.note;

export const priceText = ({ price }: EventListing): string | undefined => price && (price.amount === 0 ? t("cards.events.free") : moneyText(price, activeLocale()));

export const sellerOf = ({ price, url }: EventListing): string => price?.source.name ?? siteOf(url);

const everySellerSaidOnce = (events: EventListing[]): boolean =>
  events.length > 1 && events.every((listing) => !listing.price && sellerOf(listing) === sellerOf(events[0]!));

let pen: CanvasRenderingContext2D | null | undefined;

function widthOf(text: string): number {
  pen ??= document.createElement("canvas").getContext("2d");
  if (!pen) return 0;
  pen.font = `14px ${getComputedStyle(document.body).fontFamily}`;
  return pen.measureText(text).width;
}

export const size: CardSize<"events", EventsLayout> = ({ events }: EventsCard, room) => {
  const lineShown = events.some(lineText);
  if (events.every(({ category }) => category === "film")) {
    const tile = Math.min(FILM.tile, room);
    const picture = Math.round(tile * FILM.posterPerWidth);
    return { form: "films", tile, picture, titleLines: 1, lineShown, sellerShown: false, width: room, height: picture + FILM.around + LINE + (lineShown ? FILM.lineAbove + LINE : 0) };
  }
  const tile = Math.min(LISTING.tile, room);
  const picture = Math.round(tile * LISTING.picturePerWidth);
  const titleLines = events.some(({ name }) => widthOf(name) > tile - TEXT_SIDES) ? 2 : 1;
  const sellerShown = !everySellerSaidOnce(events);
  const height = picture + LISTING.hairline + LISTING.around + titleLines * LINE + (lineShown ? LINE_ABOVE + LINE : 0) + (sellerShown ? LISTING.seller : 0);
  return { form: "listings", tile, picture, titleLines, lineShown, sellerShown, width: room, height };
};
