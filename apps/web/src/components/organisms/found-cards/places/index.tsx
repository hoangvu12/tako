import { useMemo, type ReactNode } from "react";
import { ExternalLink, Phone } from "@/icons";
import { openExternalLink } from "@/lib/app-links";
import { cn } from "@/lib/cn";
import { activeLocale, t } from "@/lib/i18n";
import type { Place, PlacesCard } from "../../../../../../../packages/shared/cards/places";
import type { TakoColor } from "../../../../../../../packages/shared/wire";
import { Fact, Facts } from "@/components/organisms/found-cards/frame/Facts";
import { Photo } from "@/components/organisms/found-cards/frame/Photo";
import { reviewsText } from "@/components/organisms/found-cards/frame/rating";
import { Score } from "@/components/organisms/found-cards/frame/Score";
import { CardRoot, TILE_SURFACE } from "@/components/organisms/found-cards/frame/Shell";
import { SourceLine } from "@/components/organisms/found-cards/frame/SourceLine";
import { Strip } from "@/components/organisms/found-cards/frame/Strip";
import { Tile, TileOpener } from "@/components/organisms/found-cards/frame/Tile";
import type { MapPin } from "@/components/organisms/found-cards/map/CardMap";
import { TileMap, type MapTile } from "@/components/organisms/found-cards/map/TileMap";
import type { CardItem, CardProps, DetailProps } from "@/components/organisms/found-cards/view";
import { clockText, nextChangeText, OpenWord, openStateOf, PriceMarks, RatingPill, useNow } from "./facts";
import { kindIcon, kindWord } from "./kinds";
import { PhotoRow, PhotoRows } from "./PhotoRows";
import { addressShown, MAP, STRIP, type PlacesLayout } from "./size";

const MAP_CLEAR = { top: 83, right: 57, bottom: MAP.height - 270, left: 45 };

const onOpenMap = ({ lat, lon }: NonNullable<Place["position"]>): string => `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lon}#map=17/${lat}/${lon}`;
const pageOf = ({ url, position }: Place): string | undefined => url ?? (position && onOpenMap(position));
const itemOf = (place: Place): CardItem => ({ id: place.id, name: place.name, url: pageOf(place) });
const countText = (count: number): string => count === 1 ? t("cards.places.count.one") : t("cards.places.count", { count: new Intl.NumberFormat(activeLocale()).format(count) });

function Dotted({ children }: { children: ReactNode[] }) {
  const shown = children.filter(Boolean);
  return shown.map((part, index) => <span key={index}>{index > 0 && <span aria-hidden="true"> · </span>}{part}</span>);
}

interface Shown { place: Place; timeZone?: string; now: number; address?: string; onOpen(): void }

function StatusLine({ place, timeZone, now, withNext, className }: Pick<Shown, "place" | "timeZone" | "now"> & { withNext?: boolean; className: string }) {
  const state = openStateOf(place, timeZone, now);
  const kind = kindWord(place);
  if (!state && !kind) return null;
  return <span dir="auto" className={cn("truncate text-[13px] leading-[18px]", className)}><Dotted>{[state && <OpenWord state={state} />, state && withNext && nextChangeText(state, timeZone!, now), kind]}</Dotted></span>;
}

function PriceLine({ place: { priceLevel }, address, className }: Pick<Shown, "place" | "address"> & { className: string }) {
  if (!priceLevel && !address) return null;
  return <span dir="auto" title={address} className={cn("truncate text-[13px] leading-[18px]", className)}><Dotted>{[priceLevel && <PriceMarks level={priceLevel.level} />, address]}</Dotted></span>;
}

function Row({ place, timeZone, now, address, onOpen }: Shown) {
  return (
    <PhotoRow onOpen={onOpen} photo={place.photo?.url} missing={kindIcon(place)} rating={place.rating} name={place.name}>
      <StatusLine place={place} timeZone={timeZone} now={now} withNext className="text-ink-secondary" />
      <PriceLine place={place} address={address} className="text-ink-secondary" />
    </PhotoRow>
  );
}

function StripTile({ place, timeZone, now, address, onOpen, width, height }: Shown & { width: number; height: number }) {
  const state = openStateOf(place, timeZone, now);
  const kind = kindWord(place);
  const { priceLevel, rating } = place;
  return (
    <li style={{ width }} className="flex shrink-0">
      <Tile style={{ height }} className="w-full">
        <TileOpener onOpen={onOpen} className="h-full">
          <Photo src={place.photo?.url} fit="cover" missing={kindIcon(place)} style={{ height: STRIP.photo }} className="w-full" />
          <span className="flex w-full min-w-0 flex-1 flex-col gap-0.5 px-3 pb-3 pt-2.5">
            <span dir="auto" title={place.name} className="truncate text-[14px] font-medium leading-5">{place.name}</span>
            {(kind || priceLevel) && <span dir="auto" className="truncate text-[14px] leading-5 text-ink-secondary"><Dotted>{[kind, priceLevel && <PriceMarks level={priceLevel.level} />]}</Dotted></span>}
            {(state || rating) && <span className="truncate text-[14px] leading-5 text-ink-secondary"><Dotted>{[state && <OpenWord state={state} />, rating && <Score rating={rating} />]}</Dotted></span>}
            {address && <span dir="auto" title={address} className="mt-auto truncate text-[13px] leading-[18px] text-ink-tertiary">{address}</span>}
          </span>
        </TileOpener>
      </Tile>
    </li>
  );
}

function OnMap({ card, layout, botColor, shown }: { card: PlacesCard; layout: PlacesLayout; botColor?: TakoColor; shown(place: Place): Shown }) {
  const pins = useMemo(() => card.places.flatMap((place): MapPin[] => place.position ? [{ id: place.id, position: place.position, name: place.name, photo: place.photo?.url, icon: kindIcon(place) }] : []), [card]);
  const tiles = card.places.map((place): MapTile => {
    const { timeZone, now, address, onOpen } = shown(place);
    return {
      id: place.id, name: place.name, onOpen,
      photo: <><Photo src={place.photo?.url} fit="cover" missing={kindIcon(place)} className="size-full" /><RatingPill rating={place.rating} /></>,
      lines: <><StatusLine place={place} timeZone={timeZone} now={now} className="text-ink-tertiary" /><PriceLine place={place} address={address} className="mt-1 text-ink-tertiary" /></>,
    };
  });
  return <TileMap inChatSize={layout} pins={pins} tiles={tiles} tile={{ width: layout.tileWidth, height: MAP.tile.height }} countLabel={countText(card.places.length)} label={t("cards.places.label")} botColor={botColor} clear={MAP_CLEAR} />;
}

export function Card({ card, openItem, botColor, layout }: CardProps<"places", PlacesLayout>) {
  const now = useNow();
  const address = addressShown(card);
  const shown = (place: Place): Shown => ({ place, timeZone: card.timeZone, now, address: address(place), onOpen: () => openItem(itemOf(place)) });
  return (
    <CardRoot kind="places">
      {layout.form === "map" && <OnMap card={card} layout={layout} botColor={botColor} shown={shown} />}
      {layout.form === "rows" && (
        <PhotoRows label={t("cards.places.label")}>{card.places.map((place) => <Row key={place.id} {...shown(place)} />)}</PhotoRows>
      )}
      {layout.form === "strip" && (
        <Strip label={t("cards.places.label")} scrollStep={Math.round(layout.width * 0.8)} arrows="compact" arrowCentreY={layout.height / 2} fade={{ clear: 0, solid: 40 }}>
          {card.places.map((place) => <StripTile key={place.id} {...shown(place)} width={layout.tileWidth} height={layout.height} />)}
        </Strip>
      )}
    </CardRoot>
  );
}

const WEEK_STARTS = Date.UTC(2024, 0, 1);
const DAY_MS = 86_400_000;

function Week({ place: { hours } }: { place: Place }) {
  const day = new Intl.DateTimeFormat(activeLocale(), { weekday: "long", timeZone: "UTC" });
  return (
    <ul role="list" className="flex flex-col gap-1">
      {hours!.week.map((spans, index) => (
        <li key={index} className="flex justify-between gap-4">
          <span>{day.format(WEEK_STARTS + index * DAY_MS)}</span>
          <span className="text-end tabular-nums text-ink-secondary">{spans.length ? spans.map(([open, close]) => `${clockText(open)} – ${clockText(close % 1_440)}`).join(", ") : t("cards.places.closed")}</span>
        </li>
      ))}
    </ul>
  );
}

function PlacePage({ place, timeZone }: { place: Place; timeZone?: string }) {
  const now = useNow();
  const { name, photo, address, phone, url, note, rating, priceLevel, hours, position } = place;
  const state = openStateOf(place, timeZone, now);
  const kind = kindWord(place);
  const source = rating?.source ?? priceLevel?.source ?? hours?.source;
  return (
    <article className="mx-auto flex w-full min-w-0 max-w-[680px] flex-col gap-4">
      <div className="flex flex-col gap-1">
        <Photo src={photo?.url} fit="cover" missing={kindIcon(place)} className="h-[132px] w-full rounded-[16px]" />
        {photo?.credit && (
          <button type="button" onClick={() => void openExternalLink(photo.credit!.page)} className="cursor-pointer self-end rounded-[4px] text-end text-[12px] leading-4 text-ink-tertiary underline-offset-2 outline-none hover:underline">
            {t("cards.places.photoBy", { author: [photo.credit.author, photo.credit.licence].filter(Boolean).join(", ") })}
          </button>
        )}
      </div>
      <div className="flex min-w-0 flex-col gap-1">
        <h2 dir="auto" className="break-words text-[22px] font-semibold leading-7">{name}</h2>
        <p className="flex flex-wrap items-center gap-x-1 text-[14px] leading-5 text-ink-secondary">
          <Dotted>{[kind, rating && <><Score rating={rating} />{rating.count !== undefined && <span aria-hidden="true"> ({reviewsText(rating.count)})</span>}</>, priceLevel && <PriceMarks level={priceLevel.level} />]}</Dotted>
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        {position && <button type="button" onClick={() => void openExternalLink(onOpenMap(position))} className="ui-button ui-button-pill ui-button-lg gap-1.5">{t("cards.places.onMap")}<ExternalLink size={14} aria-hidden="true" /></button>}
        {url && <button type="button" onClick={() => void openExternalLink(url)} className="ui-button ui-button-pill ui-button-lg gap-1.5">{t("cards.places.website")}<ExternalLink size={14} aria-hidden="true" /></button>}
        {phone && <a href={`tel:${phone.replace(/[^\d+]/gu, "")}`} className="ui-button ui-button-pill ui-button-lg gap-1.5"><Phone size={14} aria-hidden="true" />{t("cards.places.call")}</a>}
      </div>
      {note && <p dir="auto" className="rounded-[16px] bg-ink/[0.06] px-4 py-3.5 text-[14px] leading-5">{note}</p>}
      {(hours || address || phone) && (
        <div className={cn("rounded-[16px] pt-1.5", TILE_SURFACE)}>
          <Facts>
            {hours && (
              <Fact label={t("cards.places.hours")}>
                {state && <p className="mb-2"><Dotted>{[<OpenWord state={state} />, nextChangeText(state, timeZone!, now)]}</Dotted></p>}
                <Week place={place} />
              </Fact>
            )}
            {address && <Fact label={t("cards.places.address")}><span dir="auto">{address}</span></Fact>}
            {phone && <Fact label={t("cards.places.phone")}><span dir="ltr">{phone}</span></Fact>}
          </Facts>
        </div>
      )}
      {source && <SourceLine source={source} />}
    </article>
  );
}

export function Detail({ card, itemId }: DetailProps<"places">) {
  const place = card.places.find(({ id }) => id === itemId);
  return <CardRoot kind="places">{place && <PlacePage place={place} timeZone={card.timeZone} />}</CardRoot>;
}
