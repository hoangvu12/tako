import { use, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ExternalLink, Phone } from "@/icons";
import { openExternalLink } from "@/lib/app-links";
import { cn } from "@/lib/cn";
import { activeLocale, t } from "@/lib/i18n";
import type { Place, PlacesCard } from "../../../../../../packages/shared/cards/places";
import { ChatRowsContext } from "../../ChatRows";
import { Fact, Facts } from "../frame/Facts";
import { Photo } from "../frame/Photo";
import { reviewsText } from "../frame/rating";
import { Score } from "../frame/Score";
import { CardRoot, TILE_SURFACE } from "../frame/Shell";
import { SourceLine } from "../frame/SourceLine";
import { Strip } from "../frame/Strip";
import { Tile, TileOpener } from "../frame/Tile";
import { CardMap, type MapPin } from "../map/CardMap";
import type { CardItem, CardProps, DetailProps } from "../view";
import { clockText, nextChangeText, OpenWord, openStateOf, PriceMarks, RatingPill, useNow } from "./facts";
import { kindIcon, kindWord } from "./kinds";
import { addressShown, MAP, STRIP, type PlacesLayout } from "./size";

const PICKED_MS = 900;
const MAP_CLEAR = { top: 83, right: 45, bottom: MAP.height - 270, left: 45 };
const NEUTRAL_PIN = "var(--color-accent)";
const HOVER_FILL = "hover:bg-[color-mix(in_srgb,var(--color-ink)_8%,var(--color-card))] focus-visible:bg-[color-mix(in_srgb,var(--color-ink)_8%,var(--color-card))]";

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

function MapTile({ place, timeZone, now, address, onOpen, width, picked, onActive }: Shown & { width: number; picked: boolean; onActive(active: boolean): void }) {
  return (
    <li style={{ width }} className="shrink-0">
      <button type="button" data-place={place.id} onClick={onOpen}
        onPointerEnter={() => onActive(true)} onPointerLeave={() => onActive(false)} onFocus={() => onActive(true)} onBlur={() => onActive(false)}
        className={cn("flex h-24 w-full cursor-pointer items-center gap-3 overflow-hidden rounded-[20px] bg-card pe-3 text-start shadow-[0_6px_6px_rgb(0_0_0/0.04),0_1px_2px_rgb(0_0_0/0.07)] outline-none transition-colors duration-[120ms]", HOVER_FILL,
          "focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent", picked && "shadow-[inset_0_0_0_2px_var(--color-accent)]")}>
        <span className="relative size-24 shrink-0">
          <Photo src={place.photo?.url} fit="cover" missing={kindIcon(place)} className="size-full" />
          <RatingPill place={place} />
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span dir="auto" title={place.name} className="truncate text-[14px] font-medium leading-5">{place.name}</span>
          <StatusLine place={place} timeZone={timeZone} now={now} className="text-ink-tertiary" />
          <PriceLine place={place} address={address} className="mt-1 text-ink-tertiary" />
        </span>
      </button>
    </li>
  );
}

function Row({ place, timeZone, now, address, onOpen }: Shown) {
  return (
    <li>
      <button type="button" onClick={onOpen} className={cn("flex h-24 w-full cursor-pointer items-center gap-3.5 rounded-[16px] px-2.5 text-start outline-none transition-colors duration-[120ms]", HOVER_FILL)}>
        <span className="relative size-[76px] shrink-0">
          <Photo src={place.photo?.url} fit="cover" missing={kindIcon(place)} className="size-full rounded-[12px]" />
          <RatingPill place={place} />
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span dir="auto" title={place.name} className="truncate text-[14px] font-medium leading-5">{place.name}</span>
          <StatusLine place={place} timeZone={timeZone} now={now} withNext className="text-ink-secondary" />
          <PriceLine place={place} address={address} className="text-ink-secondary" />
        </span>
      </button>
    </li>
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

function OnMap({ card, layout, shown }: { card: PlacesCard; layout: PlacesLayout; shown(place: Place): Shown }) {
  const tiles = useRef<HTMLUListElement>(null);
  const [active, setActive] = useState<string>();
  const [picked, setPicked] = useState<string>();
  const tint = use(ChatRowsContext)?.botColor;
  const pins = useMemo(() => card.places.flatMap((place): MapPin[] => place.position ? [{ id: place.id, position: place.position, name: place.name, photo: place.photo?.url, icon: kindIcon(place) }] : []), [card]);
  useEffect(() => {
    if (picked === undefined) return;
    const done = setTimeout(() => setPicked(undefined), PICKED_MS);
    return () => clearTimeout(done);
  }, [picked]);
  const pick = (id: string) => {
    const tile = tiles.current!.querySelector<HTMLElement>(`[data-place="${id}"]`)!;
    tile.scrollIntoView({ block: "nearest", inline: "center" });
    tile.focus({ preventScroll: true });
    setPicked(id);
  };
  return (
    <CardMap inChatSize={layout} pins={pins} countLabel={countText(card.places.length)} tint={tint ? `var(--identity-${tint})` : NEUTRAL_PIN} clear={MAP_CLEAR} activeId={active} onPick={pick}>
      <ul ref={tiles} role="list" aria-label={t("cards.places.label")} className="absolute inset-x-0 bottom-0 flex gap-3 overflow-x-auto scroll-smooth p-3 [scrollbar-width:none] motion-reduce:scroll-auto">
        {card.places.map((place) => <MapTile key={place.id} {...shown(place)} width={layout.tileWidth} picked={picked === place.id} onActive={(on) => setActive(on ? place.id : undefined)} />)}
      </ul>
    </CardMap>
  );
}

export function Card({ card, openItem, layout }: CardProps<"places", PlacesLayout>) {
  const now = useNow();
  const address = addressShown(card);
  const shown = (place: Place): Shown => ({ place, timeZone: card.timeZone, now, address: address(place), onOpen: () => openItem(itemOf(place)) });
  return (
    <CardRoot kind="places">
      {layout.form === "map" && <OnMap card={card} layout={layout} shown={shown} />}
      {layout.form === "rows" && (
        <ul role="list" aria-label={t("cards.places.label")} className={cn("rounded-[22px] p-1.5", TILE_SURFACE)}>
          {card.places.map((place) => <Row key={place.id} {...shown(place)} />)}
        </ul>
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
