import { Award, Calendar, Film, Music, Star, type GlyphIcon } from "@/icons";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import type { EventCategory, EventListing } from "../../../../../../../packages/shared/cards/events";
import { OpenPage } from "@/components/organisms/found-cards/frame/Page";
import { Photo } from "@/components/organisms/found-cards/frame/Photo";
import { BOX_SURFACE, CardRoot } from "@/components/organisms/found-cards/frame/Shell";
import { SiteLine } from "@/components/organisms/found-cards/frame/SiteLine";
import { SourceLine } from "@/components/organisms/found-cards/frame/SourceLine";
import { Strip } from "@/components/organisms/found-cards/frame/Strip";
import { Tile, TileOpener } from "@/components/organisms/found-cards/frame/Tile";
import type { CardItem, CardProps, DetailProps } from "@/components/organisms/found-cards/view";
import { lineText, priceText, sellerOf, whenText, type EventsLayout } from "./size";

const ICONS: Record<EventCategory, GlyphIcon> = { film: Film, music: Music, sports: Award, stage: Star, other: Calendar };

const iconOf = ({ category = "other" }: EventListing): GlyphIcon => ICONS[category];
const itemOf = ({ id, name, url }: EventListing): CardItem => ({ id, name, url });

function Seller({ listing }: { listing: EventListing }) {
  const price = priceText(listing);
  return (
    <span className="flex w-full min-w-0 items-center justify-between gap-2 pt-3">
      <SiteLine name={sellerOf(listing)} url={listing.url} className="gap-2 text-[14px] leading-5" />
      {price && <span className="shrink-0 text-[14px] font-medium leading-5 tabular-nums">{price}</span>}
    </span>
  );
}

function ListingTile({ listing, layout: { picture, titleLines, lineShown, sellerShown }, onOpen }: { listing: EventListing; layout: EventsLayout; onOpen(): void }) {
  return (
    <div className={cn("flex w-full min-w-0 flex-col overflow-hidden rounded-[20px]", BOX_SURFACE)}>
      <TileOpener onOpen={onOpen} className="h-full">
        <Photo src={listing.photo} fit="cover" missing={iconOf(listing)} style={{ height: picture }} className="w-full shadow-[0_0.5px_0_color-mix(in_srgb,var(--color-ink)_10%,transparent)]" />
        <span className="mt-[0.5px] flex w-full min-w-0 flex-1 flex-col px-4 py-3.5">
          <span dir="auto" title={listing.name} style={{ minHeight: titleLines * 20 }} className="mt-0.5 line-clamp-2 text-[14px] leading-5 [overflow-wrap:anywhere]">{listing.name}</span>
          <span className="mt-auto flex w-full min-w-0 flex-col">
            {lineShown && <span dir="auto" className="mt-0.5 h-5 truncate text-[14px] leading-5 text-ink-secondary">{lineText(listing)}</span>}
            {sellerShown && <span className="mt-1.5"><Seller listing={listing} /></span>}
          </span>
        </span>
      </TileOpener>
    </div>
  );
}

function FilmTile({ listing, layout: { picture, lineShown }, onOpen }: { listing: EventListing; layout: EventsLayout; onOpen(): void }) {
  return (
    <Tile className="w-full">
      <TileOpener onOpen={onOpen}>
        <Photo src={listing.photo} fit="cover" missing={Film} style={{ height: picture }} className="w-full" photoClassName="object-top" />
        <span className="flex w-full min-w-0 flex-col px-4 pb-3 pt-2.5">
          <span dir="auto" title={listing.name} className="truncate text-[14px] font-medium leading-5">{listing.name}</span>
          {lineShown && <span dir="auto" className="mt-1 h-5 truncate text-[14px] leading-5 text-ink-secondary">{listing.note ?? lineText(listing)}</span>}
        </span>
      </TileOpener>
    </Tile>
  );
}

export function Card({ card: { events }, openItem, layout }: CardProps<"events", EventsLayout>) {
  const { form, tile, width, height } = layout;
  const OneTile = form === "films" ? FilmTile : ListingTile;
  return (
    <CardRoot kind="events">
      <Strip label={t("cards.events.label")} arrows="compact" arrowCentreY={height / 2} scrollStep={Math.max(tile + 12, Math.floor(width * 0.8))}>
        {events.map((listing) => (
          <li key={listing.id} style={{ width: tile, height }} className="flex shrink-0">
            <OneTile listing={listing} layout={layout} onOpen={() => openItem(itemOf(listing))} />
          </li>
        ))}
      </Strip>
    </CardRoot>
  );
}

function ticketsMessage(listing: EventListing): string {
  const subject = [listing.name, whenText(listing), listing.venue].filter(Boolean).join(", ");
  return t("cards.events.ticketsMessage", { event: subject, seller: sellerOf(listing) });
}

function EventPage({ listing, sendAsPerson }: { listing: EventListing; sendAsPerson?(text: string): void }) {
  const { name, url, photo, note, price, category } = listing;
  const line = lineText(listing);
  return (
    <article className="mx-auto flex w-full min-w-0 max-w-[680px] flex-col gap-4">
      <Photo src={photo} fit="cover" missing={iconOf(listing)} photoClassName={cn(category === "film" && "object-top")}
        className={cn("rounded-[16px]", category === "film" ? "aspect-[2/3] w-[200px] max-w-full" : "aspect-[1200/630] w-full")} />
      <div className="flex min-w-0 flex-col gap-1">
        <SiteLine name={sellerOf(listing)} url={url} />
        <h2 dir="auto" className="break-words text-[22px] font-semibold leading-7">{name}</h2>
        {line && line !== note && <p dir="auto" className="text-[14px] leading-5 text-ink-secondary">{line}</p>}
        {price && <p className="mt-1 text-[22px] font-medium leading-7 tabular-nums">{priceText(listing)}</p>}
      </div>
      {note && <p dir="auto" className="rounded-[16px] bg-ink/[0.06] px-4 py-3.5 text-[14px] leading-5">{note}</p>}
      <div className="flex flex-wrap gap-2">
        {sendAsPerson && <button type="button" onClick={() => sendAsPerson(ticketsMessage(listing))} className="ui-button ui-button-primary ui-button-pill ui-button-lg font-medium">{t("cards.events.getTickets")}</button>}
        <OpenPage url={url} />
      </div>
      {price && <SourceLine source={price.source} />}
    </article>
  );
}

export function Detail({ card, itemId, sendAsPerson }: DetailProps<"events">) {
  const listing = card.events.find(({ id }) => id === itemId);
  return <CardRoot kind="events">{listing && <EventPage listing={listing} sendAsPerson={sendAsPerson} />}</CardRoot>;
}
