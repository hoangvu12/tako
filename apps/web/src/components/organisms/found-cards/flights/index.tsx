import { useState } from "react";
import { ArrowRight, ChevronDown, TriangleAlert } from "@/icons";
import { cn } from "@/lib/cn";
import { activeLocale, t } from "@/lib/i18n";
import { stopsOf, type FlightOffer, type FlightsCard } from "../../../../../../../packages/shared/cards/flights";
import type { Money } from "../../../../../../../packages/shared/cards/card";
import { moneyText } from "../../../../../../../packages/shared/cards/read";
import { daysBetween } from "../../../../../../../packages/shared/cards/travel";
import { Box, CardRoot } from "@/components/organisms/found-cards/frame/Shell";
import { SourceLine } from "@/components/organisms/found-cards/frame/SourceLine";
import { BookButton } from "@/components/organisms/found-cards/travel/BookButton";
import { Page, PageTitle } from "@/components/organisms/found-cards/frame/Page";
import { OldPrices } from "@/components/organisms/found-cards/travel/Page";
import { arePricesOld } from "@/components/organisms/found-cards/travel/prices";
import { RefreshPrices } from "@/components/organisms/found-cards/travel/RefreshPrices";
import { clockTime, weekDay } from "@/components/organisms/found-cards/travel/when";
import type { CardProps, DetailProps } from "@/components/organisms/found-cards/view";
import { AirlineMark, durationText, Journey, stopsText } from "./Journey";
import { FIRST_SHOWN, FOOTER, hasFareRow, headerHeight, MORE, MORE_ADDS, NO_TABS, offersOf, ROW, SINGLE, singleTotalHeight, TABS, totalText, tripLines, type FlightsLayout } from "./size";

const SOURCE_FITS = "flex min-w-0 [&>button]:min-w-0 [&>button]:max-w-full touch:[&>button]:py-1";
const ONE_LINE = cn(SOURCE_FITS, "[&>button]:self-center [&>button]:truncate");
const TWO_LINES = cn(SOURCE_FITS, "[&>button]:line-clamp-2");
const FACT_ROW = "flex min-w-0 items-start gap-5 px-4 pt-4";
const FACT_LABEL = "w-[72px] shrink-0 text-[13px] leading-[18px] text-ink-secondary";
const QUIET_BUTTON = "relative flex h-8 shrink-0 cursor-pointer items-center rounded-full px-3 text-[14px] font-medium leading-5 outline-none transition-colors duration-[120ms] hover:bg-ink/[0.08] active:bg-ink/[0.12] touch:after:absolute touch:after:inset-x-0 touch:after:-inset-y-1.5";
const FILLED_BUTTON = cn(QUIET_BUTTON, "bg-ink/[0.08] hover:bg-ink/[0.12]");

const titleOf = ({ from, to }: FlightsCard): string => t("cards.flights.title", { from, to });

const differenceText = (total: Money, from: Money): string =>
  new Intl.NumberFormat(activeLocale(), { style: "currency", currency: total.currency, trailingZeroDisplay: "stripIfInteger", signDisplay: "always" }).format(total.amount - from.amount);

const firstOf = ({ segments }: FlightOffer) => segments[0]!;
const lastOf = ({ segments }: FlightOffer) => segments[segments.length - 1]!;

function stopsLine(offer: FlightOffer): string {
  const stops = stopsOf(offer);
  return stops === 0 ? stopsText(0) : `${stopsText(stops)} · ${offer.segments.slice(1).map(({ from }) => from.code).join(", ")}`;
}

const wayText = (offer: FlightOffer): string => [offer.minutes !== undefined && durationText(offer.minutes), stopsLine(offer)].filter(Boolean).join(" · ");

const lowestOf = (offers: FlightOffer[]): FlightOffer => offers.reduce((lowest, offer) => offer.total.amount < lowest.total.amount ? offer : lowest);

function PriceChanged({ card }: { card: FlightsCard }) {
  return card.previousTotal && (
    <p className="flex min-w-0 items-center gap-1.5 text-[12px] leading-4 text-warning">
      <TriangleAlert size={12} aria-hidden="true" className="shrink-0" /><span className="truncate">{t("cards.flights.priceChanged", { price: moneyText(card.previousTotal, activeLocale()) })}</span>
    </p>
  );
}

function Times({ offer, close = false, className }: { offer: FlightOffer; close?: boolean; className?: string }) {
  const later = daysBetween(firstOf(offer).depart, lastOf(offer).arrive);
  return (
    <span className={cn("flex min-w-0 items-center font-medium tabular-nums", className)}>
      <span className={cn("shrink-0", close ? "pe-1.5" : "min-w-20")}>{clockTime(firstOf(offer).depart)}</span>
      <ArrowRight size={14} aria-hidden="true" className="shrink-0 text-ink-tertiary rtl:rotate-180" />
      <span className={cn("truncate", close ? "ms-1.5" : "ms-3")}>{clockTime(lastOf(offer).arrive)}{later > 0 && <sup className="ms-0.5 text-[10px] font-normal text-ink-secondary">{t("cards.flights.daysLater", { days: later })}</sup>}</span>
    </span>
  );
}

function Header({ from, to, lines, height }: { from: string; to: string; lines: string[]; height: number }) {
  return (
    <div style={{ height }} className="flex min-w-0 flex-col px-4 pt-3.5">
      <h3 aria-label={t("cards.flights.title", { from, to })} className="flex min-w-0 items-center gap-1.5 text-[15px] font-semibold leading-[22px]">
        <span dir="auto" className="truncate">{from}</span>
        <ArrowRight size={14} aria-hidden="true" className="shrink-0 rtl:rotate-180" />
        <span dir="auto" className="truncate">{to}</span>
      </h3>
      {lines.map((line, index) => <p key={line} dir="auto" className={cn("truncate text-[14px] leading-5 text-ink-secondary", index === 0 && "mt-0.5")}>{line}</p>)}
    </div>
  );
}

function OfferRow({ offer, heading, narrow, marked, chosen, open, addsTo, onChoose, onToggle }: {
  offer: FlightOffer; heading: string; narrow: boolean; marked: boolean; chosen: boolean; open: boolean; addsTo?: Money; onChoose(): void; onToggle(): void;
}) {
  const price = <span className={cn("shrink-0 text-[14px] font-medium leading-5 tabular-nums", chosen && "text-accent-text")}>{addsTo ? differenceText(offer.total, addsTo) : totalText(offer)}</span>;
  const way = (
    <span dir="auto" className="truncate text-[12px] leading-4 text-ink-secondary">
      {wayText(offer)}{addsTo && <> · <span className="font-medium tabular-nums text-ink">{totalText(offer)}</span></>}
    </span>
  );
  return (
    <li>
      <div style={{ height: narrow ? ROW.narrowHeight : ROW.height }} className={cn("flex min-w-0 items-center rounded-[16px] transition-colors duration-[120ms]", chosen ? "bg-accent/[0.14]" : "hover:bg-ink/[0.06]")}>
        <button type="button" role="radio" aria-checked={chosen} onClick={onChoose} className={cn("flex h-full min-w-0 flex-1 cursor-pointer items-center rounded-[16px] text-start outline-none", narrow ? "gap-3 ps-3" : "gap-4 ps-4")}>
          {marked && <AirlineMark offer={offer} size={40} />}
          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="flex min-w-0 items-baseline gap-1.5 text-[14px] leading-5">
              <span dir="auto" title={offer.airline} className={cn("truncate font-medium", chosen && "text-accent-text")}>{offer.airline}</span>
              {offer.fare && !narrow && <span dir="auto" className="min-w-0 shrink-[2] truncate text-ink-secondary">{offer.fare}</span>}
              {narrow && <span className="ms-auto flex shrink-0">{price}</span>}
            </span>
            <Times offer={offer} close={narrow} className="text-[15px] leading-[22px]" />
            {narrow && way}
          </span>
          {!narrow && <span className="flex min-w-0 shrink-0 flex-col items-end gap-1.5">{price}{way}</span>}
        </button>
        <button type="button" aria-expanded={open} aria-label={t("cards.flights.details", { airline: offer.airline, time: clockTime(firstOf(offer).depart) })} onClick={onToggle}
          className={cn("relative flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full text-ink-tertiary outline-none transition-colors duration-[120ms] hover:bg-ink/[0.08] active:bg-ink/[0.12] touch:after:absolute touch:after:-inset-1.5", narrow ? "mx-1.5" : "mx-2.5")} >
          <ChevronDown size={16} aria-hidden="true" className={cn("transition-transform duration-[120ms] motion-reduce:transition-none", open && "rotate-180")} />
        </button>
      </div>
      {open && <div className="border-b-[0.5px] border-ink/[0.12] p-4"><Journey offer={offer} heading={heading} /></div>}
    </li>
  );
}

function Results({ card, sendAsPerson, layout, unfold }: Pick<CardProps<"flights", FlightsLayout>, "card" | "sendAsPerson" | "layout" | "unfold">) {
  const [tab, setTab] = useState(0);
  const [shown, setShown] = useState(FIRST_SHOWN);
  const [opened, setOpened] = useState<readonly string[]>([]);
  const [out, setOut] = useState<string>();
  const [back, setBack] = useState<string>();
  const [returning, setReturning] = useState(false);
  const listed = returning ? card.returns! : offersOf(card, tab);
  const chosenId = returning ? back : out;
  const chosen = listed.find(({ id }) => id === chosenId) ?? listed[0]!;
  const heading = returning ? t("cards.flights.returning") : t("cards.flights.departing");
  const change = (act: () => void) => () => { unfold(); act(); };
  const list = (act: () => void) => change(() => { act(); setShown(FIRST_SHOWN); setOpened([]); });
  const outbound = offersOf(card, tab).find(({ id }) => id === out) ?? offersOf(card, tab)[0]!;
  const steps = card.returns && (
    <span aria-hidden="true" className="flex shrink-0 gap-1.5">
      <span className={cn("size-2 rounded-full", returning ? "bg-ink/[0.24]" : "bg-ink")} /><span className={cn("size-2 rounded-full", returning ? "bg-ink" : "bg-ink/[0.24]")} />
    </span>
  );
  return (
    <>
      <Box>
        <Header from={returning ? card.to : card.from} to={returning ? card.from : card.to} lines={tripLines(card, returning ? card.returnDate : card.date, layout.totalsApart)} height={headerHeight(layout.totalsApart)} />
        {card.tabs ? (
          <div role="tablist" aria-label={titleOf(card)} style={{ height: TABS }} className="flex min-w-0 items-start gap-2 overflow-x-auto px-4 pt-3.5 [scrollbar-width:none]">
            {card.tabs.map(({ label }, index) => (
              <button key={label} type="button" role="tab" aria-selected={index === tab} disabled={returning} onClick={list(() => setTab(index))}
                className={cn("relative flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-full px-3 text-[14px] leading-5 outline-none transition-colors duration-[120ms] disabled:cursor-default disabled:opacity-50 touch:after:absolute touch:after:inset-x-0 touch:after:-inset-y-1.5",
                  index === tab ? "bg-ink/[0.10] font-medium" : "text-ink-secondary enabled:hover:bg-ink/[0.06]")}>
                <span dir="auto">{label}</span>
                <span className="font-normal tabular-nums text-ink-secondary">{totalText(lowestOf(offersOf(card, index)))}</span>
              </button>
            ))}
          </div>
        ) : <div style={{ height: NO_TABS }} />}
        <ul role="radiogroup" aria-label={heading} style={{ gap: ROW.gap }} className="mx-4 flex flex-col">
          {listed.slice(0, shown).map((offer) => (
            <OfferRow key={offer.id} offer={offer} heading={heading} narrow={layout.narrow} marked={layout.marked} chosen={offer.id === chosen.id} open={opened.includes(offer.id)} addsTo={returning ? outbound.total : undefined}
              onChoose={() => (returning ? setBack : setOut)(offer.id)} onToggle={change(() => setOpened(opened.includes(offer.id) ? opened.filter((id) => id !== offer.id) : [...opened, offer.id]))} />
          ))}
        </ul>
        {listed.length > shown && (
          <button type="button" onClick={change(() => setShown(shown + MORE_ADDS))} style={{ height: MORE, marginTop: ROW.gap }}
            className="mx-4 flex w-[calc(100%-32px)] cursor-pointer items-center justify-center rounded-[16px] text-[14px] font-medium leading-5 text-ink-secondary outline-none transition-colors duration-[120ms] hover:bg-ink/[0.06] active:bg-ink/[0.10]">
            {t("cards.flights.more")}
          </button>
        )}
        <div style={{ height: layout.narrow ? FOOTER.narrowHeight : FOOTER.height }} className={cn("mt-4 flex min-w-0 pt-2.5", layout.narrow ? "flex-col-reverse justify-end gap-2 px-4" : "items-start justify-between gap-3 px-8")}>
          <span className={cn(TWO_LINES, "items-center gap-3", !layout.narrow && "min-h-8")}>
            {!layout.narrow && steps}
            <SourceLine source={chosen.total.source} />
          </span>
          <span className="flex shrink-0 items-center justify-end gap-2">
            {layout.narrow && <span className="me-auto">{steps}</span>}
            {returning && <button type="button" onClick={list(() => setReturning(false))} className={FILLED_BUTTON}>{t("cards.flights.back")}</button>}
            {card.returns && !returning
              ? <button type="button" onClick={list(() => setReturning(true))} className="ui-button ui-button-primary ui-button-pill font-medium">{t("cards.flights.chooseReturn")}</button>
              : <BookButton label={t(returning ? "cards.flights.bookBoth" : "cards.flights.bookFlight")} url={chosen.url} />}
          </span>
        </div>
      </Box>
      {layout.pricesOld && <RefreshPrices message={t("cards.flights.refreshMessage")} sendAsPerson={sendAsPerson} className="mt-3" />}
    </>
  );
}

function Single({ card, openItem, sendAsPerson, layout, unfolded, unfold }: CardProps<"flights", FlightsLayout>) {
  const [offer] = card.offers as [FlightOffer];
  const terms = [offer.refunds, offer.changes, offer.bags].filter(Boolean).join(" · ");
  const facts = [weekDay(firstOf(offer).depart), offer.airline, ...offer.segments.map(({ flight }) => flight), offer.minutes !== undefined && durationText(offer.minutes), stopsOf(offer) > 0 && stopsLine(offer)].filter(Boolean).join(" · ");
  return (
    <>
      <Box>
        <Header from={card.from} to={card.to} lines={tripLines(card, card.date ?? firstOf(offer).depart, layout.totalsApart)} height={headerHeight(layout.totalsApart)} />
        <div style={{ height: SINGLE.leg }} className="flex min-w-0 items-start gap-3 px-4 pt-[17px]">
          {layout.marked && <AirlineMark offer={offer} size={32} className="mt-0.5" />}
          <span className="flex min-w-0 flex-1 flex-col">
            <Times offer={offer} close className="text-[15px] leading-5" />
            <span dir="auto" title={facts} className="truncate text-[13px] leading-[17px] text-ink-secondary">{facts}</span>
          </span>
        </div>
        <div style={{ height: singleTotalHeight(card, layout.narrow) }} className={FACT_ROW}>
          <span className={FACT_LABEL}>{t("cards.flights.total")}</span>
          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="flex items-baseline gap-1.5 text-[13px] leading-[18px] tabular-nums">
              {card.previousTotal && <s className="text-ink-tertiary">{moneyText(card.previousTotal, activeLocale())}</s>}
              <span className="font-semibold">{totalText(offer)}</span>
            </span>
            <PriceChanged card={card} />
            <span className={layout.narrow ? TWO_LINES : ONE_LINE}><SourceLine source={offer.total.source} /></span>
          </span>
        </div>
        {hasFareRow(offer) && (
          <div style={{ height: SINGLE.fare }} className={cn(FACT_ROW, "relative before:absolute before:inset-x-4 before:top-0 before:h-[0.5px] before:bg-ink/[0.12]")}>
            <span className={FACT_LABEL}>{t("cards.flights.fare")}</span>
            <span className="flex min-w-0 flex-1 flex-col gap-px">
              {offer.fare && <span dir="auto" className="truncate text-[14px] leading-5">{offer.fare}</span>}
              {terms && <span dir="auto" title={terms} className="truncate text-[12px] leading-4 text-ink-secondary">{terms}</span>}
            </span>
          </div>
        )}
        {unfolded && <div className="border-t-[0.5px] border-ink/[0.12] p-4"><Journey offer={offer} heading={t("cards.flights.departing")} /></div>}
        <div style={{ height: SINGLE.footer }} className="flex min-w-0 items-start justify-end gap-2 px-4 pt-3">
          {!unfolded && <button type="button" onClick={() => { if (!openItem({ id: offer.id, name: titleOf(card) })) unfold(); }} className={FILLED_BUTTON}>{t("cards.flights.fullDetails")}</button>}
          <BookButton label={t("cards.flights.book")} url={offer.url} />
        </div>
      </Box>
      {layout.pricesOld && <RefreshPrices message={t("cards.flights.refreshMessage")} sendAsPerson={sendAsPerson} className="mt-3" />}
    </>
  );
}

export function Card(props: CardProps<"flights", FlightsLayout>) {
  return (
    <CardRoot kind="flights">
      {props.layout.form === "single" ? <Single {...props} /> : <Results card={props.card} sendAsPerson={props.sendAsPerson} layout={props.layout} unfold={props.unfold} />}
    </CardRoot>
  );
}

export function Detail({ card, itemId, sendAsPerson }: DetailProps<"flights">) {
  const returning = card.returns?.some(({ id }) => id === itemId) ?? false;
  const offer = [...card.offers, ...(card.returns ?? [])].find(({ id }) => id === itemId) ?? card.offers[0]!;
  return (
    <CardRoot kind="flights" className="@container">
      <Page>
        <div className="flex min-w-0 items-center gap-3">
          <AirlineMark offer={offer} size={40} />
          <div className="flex min-w-0 flex-col">
            <PageTitle>{titleOf(card)}</PageTitle>
            <p dir="auto" className="text-[13px] leading-[18px] text-ink-secondary">{[offer.airline, wayText(offer), offer.fare].filter(Boolean).join(" · ")}</p>
          </div>
        </div>
        <div className="flex flex-col">
          <p className="text-[22px] font-medium leading-7 tabular-nums">{totalText(offer)}</p>
          <PriceChanged card={card} />
        </div>
        <div className="flex flex-col gap-2">
          <BookButton label={t("cards.flights.bookFlight")} url={offer.url} className="ui-button-lg" />
          {sendAsPerson && arePricesOld([offer.total]) && <OldPrices message={t("cards.flights.refreshMessage")} sendAsPerson={sendAsPerson} />}
        </div>
        <Box className="p-4"><Journey offer={offer} heading={returning ? t("cards.flights.returning") : t("cards.flights.departing")} /></Box>
        <SourceLine source={offer.total.source} />
      </Page>
    </CardRoot>
  );
}
