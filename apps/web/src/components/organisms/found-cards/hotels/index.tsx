import { useMemo, useState, type ReactNode } from "react";
import { Building2, ChevronRight, LayoutGrid, MapIcon } from "@/icons";
import { cn } from "@/lib/cn";
import { activeLocale, t } from "@/lib/i18n";
import { siteOf } from "../../../../../../../packages/shared/cards/card";
import type { Hotel, HotelsCard } from "../../../../../../../packages/shared/cards/hotels";
import { daysBetween } from "../../../../../../../packages/shared/cards/travel";
import { Photo } from "@/components/organisms/found-cards/frame/Photo";
import { reviewsText } from "@/components/organisms/found-cards/frame/rating";
import { Score } from "@/components/organisms/found-cards/frame/Score";
import { CardRoot } from "@/components/organisms/found-cards/frame/Shell";
import { SiteLine } from "@/components/organisms/found-cards/frame/SiteLine";
import { SourceLine } from "@/components/organisms/found-cards/frame/SourceLine";
import { Tile, TileOpener } from "@/components/organisms/found-cards/frame/Tile";
import type { MapPin } from "@/components/organisms/found-cards/map/CardMap";
import { TileMap } from "@/components/organisms/found-cards/map/TileMap";
import { BookButton } from "@/components/organisms/found-cards/travel/BookButton";
import { ItemRow } from "@/components/organisms/found-cards/travel/ItemRow";
import { shortMoney } from "@/components/organisms/found-cards/travel/money";
import { OpenPage, Page, PageTitle, RESULTS_GRID } from "@/components/organisms/found-cards/frame/Page";
import { KnownFacts, OldPrices } from "@/components/organisms/found-cards/travel/Page";
import { arePricesOld } from "@/components/organisms/found-cards/travel/prices";
import { RefreshPrices } from "@/components/organisms/found-cards/travel/RefreshPrices";
import { daySpan, weekDay } from "@/components/organisms/found-cards/travel/when";
import type { CardItem, CardProps, DetailProps } from "@/components/organisms/found-cards/view";
import { GAP, hasStay, HEADER, MAP, PHOTO, placeUnder, priceText, SHOWN, type HotelsLayout } from "./size";

const ALL = "all";
const MAP_CLEAR = { top: 83, right: 80, bottom: MAP.height - 282, left: 45 };
const HEADER_BUTTON = "relative flex shrink-0 cursor-pointer items-center rounded-full outline-none transition-colors duration-[120ms] hover:text-ink focus-visible:text-ink touch:after:absolute";

const itemOf = ({ id, name, url }: Hotel): CardItem => ({ id, name, url });
const labelOf = ({ place }: HotelsCard): string => place ? t("cards.hotels.labelNear", { place }) : t("cards.hotels.label");
const countText = (count: number): string => count === 1 ? t("cards.hotels.count.one") : t("cards.hotels.count", { count: new Intl.NumberFormat(activeLocale()).format(count) });
const pinText = ({ perNight, soldOut }: Hotel): string | undefined => soldOut ? t("cards.hotels.notAvailable") : perNight && shortMoney(perNight);
const counted = (count: number | undefined, one: "cards.hotels.adults.one" | "cards.hotels.children.one" | "cards.hotels.nights.one", many: "cards.hotels.adults" | "cards.hotels.children" | "cards.hotels.rooms" | "cards.hotels.nights"): string | undefined =>
  count === undefined ? undefined : count === 1 ? t(one) : t(many, { count: new Intl.NumberFormat(activeLocale()).format(count) });

function guestsText({ adults, children, rooms }: HotelsCard): string | undefined {
  const people = [counted(adults, "cards.hotels.adults.one", "cards.hotels.adults"), counted(children, "cards.hotels.children.one", "cards.hotels.children")].filter(Boolean).join(", ");
  return [people, rooms !== undefined && rooms > 1 ? t("cards.hotels.rooms", { count: rooms }) : ""].filter(Boolean).join(" · ") || undefined;
}

const nightsText = ({ checkIn, checkOut }: HotelsCard): string | undefined =>
  checkIn && checkOut ? counted(daysBetween(checkIn, checkOut), "cards.hotels.nights.one", "cards.hotels.nights") : undefined;

function PriceAndScore({ hotel }: { hotel: Hotel }) {
  const price = priceText(hotel);
  return <>{price}{price && hotel.rating && " · "}{hotel.rating && <Score rating={hotel.rating} />}</>;
}

function HotelTile({ hotel, card, bodyHeight, onOpen, children }: { hotel: Hotel; card: HotelsCard; bodyHeight?: number; onOpen: () => void; children?: ReactNode }) {
  const place = placeUnder(hotel, card);
  return (
    <Tile className="w-full">
      <TileOpener onOpen={onOpen}>
        <Photo src={hotel.photo} fit="cover" missing={Building2} style={{ height: PHOTO }} className="w-full" />
        <span style={{ height: bodyHeight }} className="flex w-full min-w-0 flex-col px-4 pb-3.5 pt-2.5">
          <span dir="auto" title={hotel.name} className="truncate text-[14px] font-medium leading-5">{hotel.name}</span>
          <span dir="auto" className="mt-1 line-clamp-2 min-h-10 text-[14px] leading-5 text-ink-secondary"><PriceAndScore hotel={hotel} /></span>
          {place && <span dir="auto" title={place} className="mt-auto truncate pt-3 text-[13px] leading-[18px] text-ink-tertiary">{place}</span>}
        </span>
      </TileOpener>
      {children}
    </Tile>
  );
}

function StayLine({ card, placeHeads, more }: { card: HotelsCard; placeHeads: boolean; more?: ReactNode }) {
  const facts = [placeHeads ? card.place : undefined, card.checkIn && daySpan(card.checkIn, card.checkOut), guestsText(card)].filter(Boolean);
  return (
    <div style={{ height: HEADER.height, marginBottom: HEADER.gap }} className="flex min-w-0 items-center justify-between gap-3 ps-3 text-ink-secondary">
      <p dir="auto" className="min-w-0 truncate text-[13px] leading-[18px] tabular-nums">{facts.join(" · ")}</p>
      <span className="flex shrink-0 items-center gap-1.5">{more}</span>
    </div>
  );
}

export function Card({ card, openItem, sendAsPerson, botColor, layout, unfold }: CardProps<"hotels", HotelsLayout>) {
  const { form, columns, tile, body, headed, placeHeads, mappable, bookable, pricesOld } = layout;
  const [allShown, setAllShown] = useState(false);
  const [onMap, setOnMap] = useState(false);
  const pins = useMemo(() => card.hotels.flatMap((hotel): MapPin[] => hotel.position ? [{ id: hotel.id, position: hotel.position, name: hotel.name, photo: hotel.photo, icon: Building2, badge: pinText(hotel) }] : []), [card]);
  const [first] = card.hotels;
  if (form === "row") {
    return (
      <CardRoot kind="hotels">
        <ItemRow onOpen={() => openItem(itemOf(first!))} title={first!.name} price={(priceText(first!) || first!.rating) && <PriceAndScore hotel={first!} />}
          photo={<Photo src={first!.photo} fit="cover" missing={Building2} style={{ width: tile }} className="h-full" />}
          line={[card.checkIn && (card.checkOut ? `${weekDay(card.checkIn)} – ${weekDay(card.checkOut)}` : weekDay(card.checkIn)), nightsText(card)].filter(Boolean).join(" · ") || undefined}
          status={first!.soldOut ? t("cards.hotels.noRooms") : pricesOld ? t("cards.travel.pricesOld") : undefined} />
      </CardRoot>
    );
  }
  const total = t("cards.hotels.all", { total: new Intl.NumberFormat(activeLocale()).format(card.hotels.length) });
  const folded = card.hotels.length > SHOWN && !allShown;
  const formSwitch = mappable && (
    <button type="button" aria-label={t(onMap ? "cards.hotels.showGrid" : "cards.hotels.showMap")} onClick={() => { unfold(); setOnMap(!onMap); }} className={cn(HEADER_BUTTON, "size-5 justify-center touch:after:-inset-3")}>
      {onMap ? <LayoutGrid size={12} aria-hidden="true" /> : <MapIcon size={12} aria-hidden="true" />}
    </button>
  );
  return (
    <CardRoot kind="hotels">
      {headed && (
        <StayLine card={card} placeHeads={placeHeads} more={<>
          {formSwitch}
          {folded && !onMap && (
            <button type="button" onClick={() => { if (!openItem({ id: ALL, name: labelOf(card) })) { unfold(); setAllShown(true); } }}
              className={cn(HEADER_BUTTON, "gap-0.5 py-1 pe-1 ps-1.5 text-[12px] leading-4 touch:after:-inset-y-2 touch:after:-start-1 touch:after:end-0")}>
              {total}<ChevronRight size={12} aria-hidden="true" />
            </button>
          )}
        </>} />
      )}
      {onMap ? (
        <TileMap inChatSize={{ width: layout.width, height: MAP.height }} pins={pins} countLabel={countText(card.hotels.length)} label={labelOf(card)} botColor={botColor} clear={MAP_CLEAR}
          tile={{ width: Math.floor(Math.min(MAP.tile.width, layout.width * MAP.tile.share)), height: MAP.tile.height }}
          tiles={card.hotels.map((hotel) => ({
            id: hotel.id, name: hotel.name, onOpen: () => openItem(itemOf(hotel)),
            photo: <Photo src={hotel.photo} fit="cover" missing={Building2} className="size-full" />,
            lines: <>
              {(priceText(hotel) || hotel.rating) && <span dir="auto" className="truncate text-[13px] leading-[18px] text-ink-secondary"><PriceAndScore hotel={hotel} /></span>}
              {hotel.place && <span dir="auto" className="truncate text-[13px] leading-[18px] text-ink-tertiary">{hotel.place}</span>}
            </>,
          }))} />
      ) : (
        <ul role="list" aria-label={labelOf(card)} style={{ gap: GAP, gridTemplateColumns: `repeat(${columns}, ${tile}px)` }} className="grid">
          {(folded ? card.hotels.slice(0, SHOWN) : card.hotels).map((hotel) => (
            <li key={hotel.id} className="flex min-w-0">
              <HotelTile hotel={hotel} card={card} bodyHeight={body} onOpen={() => openItem(itemOf(hotel))}>
                {bookable && <span className="flex justify-end px-4 pb-4 pt-2.5"><BookButton label={t("cards.hotels.book")} url={hotel.url} /></span>}
              </HotelTile>
            </li>
          ))}
        </ul>
      )}
      {pricesOld && <RefreshPrices message={t("cards.hotels.refreshMessage")} sendAsPerson={sendAsPerson} className="mt-3" />}
    </CardRoot>
  );
}

function AllHotels({ card, onPick }: { card: HotelsCard; onPick(id: string): void }) {
  return (
    <div className="flex flex-col">
      {(card.place !== undefined || hasStay(card)) && <StayLine card={card} placeHeads />}
      <ul role="list" aria-label={labelOf(card)} className={RESULTS_GRID}>
        {card.hotels.map((hotel) => <li key={hotel.id} className="flex min-w-0"><HotelTile hotel={hotel} card={card} onOpen={() => onPick(hotel.id)} /></li>)}
      </ul>
    </div>
  );
}

function HotelPage({ card, hotel, sendAsPerson, onBack }: { card: HotelsCard; hotel: Hotel; sendAsPerson?(text: string): void; onBack?: () => void }) {
  const { name, url, perNight, total, rating, soldOut, address } = hotel;
  const source = (perNight ?? total ?? rating)?.source;
  return (
    <Page back={onBack && { label: t("cards.hotels.backToAll"), go: onBack }} photo={<Photo src={hotel.photo} fit="cover" missing={Building2} className="aspect-[4/3] w-full rounded-[16px]" />}>
      <div className="flex min-w-0 flex-col gap-1">
        <div className="flex min-w-0 items-center justify-between gap-3">
          <SiteLine name={hotel.place ?? card.place ?? siteOf(url)} url={url} />
          {rating && <span className="flex shrink-0 items-center gap-1.5 text-[13px] leading-[18px] text-ink-secondary"><Score rating={rating} />{rating.count !== undefined && <span aria-hidden="true">{reviewsText(rating.count)}</span>}</span>}
        </div>
        <PageTitle>{name}</PageTitle>
        {priceText(hotel) && <p className={cn("mt-1 text-[22px] font-medium leading-7 tabular-nums", soldOut && "text-ink-secondary")}>{priceText(hotel)}</p>}
        {soldOut && <p className="text-[13px] leading-[18px] text-ink-secondary">{t("cards.hotels.noRooms")}</p>}
      </div>
      <div className="flex flex-col gap-2">
        {soldOut ? <OpenPage url={url} /> : <BookButton label={t("cards.hotels.book")} url={url} className="ui-button-lg" />}
        {sendAsPerson && arePricesOld([perNight, total]) && <OldPrices message={t("cards.hotels.refreshMessage")} sendAsPerson={sendAsPerson} />}
      </div>
      <KnownFacts facts={[
        [t("cards.hotels.fact.dates"), card.checkIn && [daySpan(card.checkIn, card.checkOut), nightsText(card)].filter(Boolean).join(" · ")],
        [t("cards.hotels.fact.guests"), guestsText(card)],
        [t("cards.hotels.fact.total"), soldOut ? undefined : total && shortMoney(total)],
        [t("cards.hotels.fact.address"), address],
      ]} />
      {source && <SourceLine source={source} />}
    </Page>
  );
}

export function Detail({ card, itemId, sendAsPerson }: DetailProps<"hotels">) {
  const [picked, setPicked] = useState<string>();
  const hotel = card.hotels.find(({ id }) => id === (picked ?? itemId));
  return (
    <CardRoot kind="hotels" className="@container">
      {hotel
        ? <HotelPage card={card} hotel={hotel} sendAsPerson={sendAsPerson} onBack={picked === undefined ? undefined : () => setPicked(undefined)} />
        : <AllHotels card={card} onPick={setPicked} />}
    </CardRoot>
  );
}
