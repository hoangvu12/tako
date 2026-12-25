import { useState, type ReactNode } from "react";
import { ArrowLeft, ExternalLink, MapPin, Star } from "@/icons";
import { openExternalLink } from "@/lib/app-links";
import { cn } from "@/lib/cn";
import { activeLocale, t } from "@/lib/i18n";
import type { Car, CarCounters, CarOffers, CarsCard, Counter } from "../../../../../../packages/shared/cards/cars";
import { moneyText } from "../../../../../../packages/shared/cards/read";
import { Fact, Facts } from "../frame/Facts";
import { List, ListRow, MoreRow } from "../frame/List";
import { Photo } from "../frame/Photo";
import { reviewsText, Score, scoreText } from "../frame/Score";
import { Box, CardRoot, TILE_SURFACE } from "../frame/Shell";
import { SiteLine } from "../frame/SiteLine";
import { SourceLine } from "../frame/SourceLine";
import { Strip } from "../frame/Strip";
import { Tile, TileOpener } from "../frame/Tile";
import { ItemRow } from "../travel/ItemRow";
import { arePricesOld } from "../travel/prices";
import { RefreshPrices } from "../travel/RefreshPrices";
import { clockSpan } from "../travel/when";
import type { CardItem, CardProps, DetailProps } from "../view";
import { CarIcon } from "./CarIcon";
import { companyOf, COUNTERS, GAP, priceText, ROWS, type CarsLayout } from "./size";

const ALL = "all";

const itemOf = ({ id, name, url }: Car | Counter): CardItem => ({ id, name, url });
const labelOf = ({ place }: CarsCard): string => place ? t("cards.cars.labelNear", { place }) : t("cards.cars.label");
const seatsText = (seats: number): string => seats === 1 ? t("cards.cars.seats.one") : t("cards.cars.seats", { count: seats });
const counterPriceText = ({ dueAtCounter }: Car): string | undefined => dueAtCounter && t("cards.cars.atCounter", { price: moneyText(dueAtCounter, activeLocale()) });
const whenOf = ({ pickUp, dropOff }: CarsCard): string | undefined => pickUp && clockSpan(pickUp, dropOff);

function CarTile({ car, photoHeight, bodyHeight, companyShown, onOpen, children }: { car: Car; photoHeight?: number; bodyHeight?: number; companyShown: boolean; onOpen: () => void; children?: ReactNode }) {
  const price = priceText(car);
  const atCounter = counterPriceText(car);
  return (
    <Tile className="w-full">
      <TileOpener onOpen={onOpen}>
        <Photo src={car.photo} fit="padded" missing={CarIcon} style={{ height: photoHeight }} className={cn("w-full", photoHeight === undefined && "aspect-[4/3]")} />
        <span style={{ height: bodyHeight }} className="flex w-full min-w-0 flex-col pb-[11px] pe-4 ps-3 pt-2.5">
          <span dir="auto" title={car.name} className="truncate text-[14px] font-medium leading-5">{car.name}</span>
          <span className="mt-1 min-h-10 text-[14px] leading-5 text-ink-secondary">
            <span dir="auto" className={atCounter ? "block truncate" : "line-clamp-2"}>
              {price}{price && car.seats !== undefined && " · "}{car.seats !== undefined && <span className="whitespace-nowrap">{seatsText(car.seats)}</span>}
            </span>
            {atCounter && <span dir="auto" className="block truncate">{atCounter}</span>}
          </span>
          {companyShown && <SiteLine name={companyOf(car)} url={car.url} className="mt-auto pt-3" />}
        </span>
      </TileOpener>
      {children}
    </Tile>
  );
}

function RentButton({ car, className }: { car: Car; className?: string }) {
  return (
    <button type="button" onClick={() => void openExternalLink(car.url)}
      className={cn("ui-button ui-button-primary ui-button-pill relative gap-1.5 font-medium touch:after:absolute touch:after:inset-x-0 touch:after:-inset-y-1.5", className)}>
      {t("cards.cars.rent")}<ExternalLink size={14} aria-hidden="true" />
    </button>
  );
}

function CounterRows({ card, openItem, unfolded, unfold }: Pick<CardProps<"cars">, "openItem" | "unfolded" | "unfold"> & { card: CarCounters }) {
  return (
    <ul role="list" aria-label={t("cards.cars.counters")} style={{ padding: COUNTERS.edge }} className={cn("w-full rounded-[22px]", TILE_SURFACE)}>
      {card.counters.map((counter) => (
        <li key={counter.id}>
          <button type="button" onClick={() => { if (!openItem(itemOf(counter))) unfold(); }} style={{ minHeight: COUNTERS.row }}
            className="flex w-full min-w-0 cursor-pointer items-center gap-3.5 rounded-[16px] px-2.5 text-start outline-none transition-colors duration-[120ms] hover:bg-ink/[0.08] focus-visible:bg-ink/[0.08]">
            <span className="relative shrink-0">
              <Photo src={counter.photo} fit="cover" missing={MapPin} className="size-[76px] rounded-[12px]" />
              {counter.rating && (
                <span role="img" aria-label={t("cards.rating", { score: scoreText(counter.rating.value) })}
                  className="absolute bottom-2 start-2 flex h-[22px] items-center gap-[3px] rounded-full bg-[#000000a3] px-1.5 text-[13px] leading-[18px] text-white backdrop-blur-[10px]">
                  <Star size={12} fill="currentColor" aria-hidden="true" />{scoreText(counter.rating.value)}
                </span>
              )}
            </span>
            <span className={cn("flex min-w-0 flex-1 flex-col gap-0.5", unfolded && "py-3")}>
              <span dir="auto" title={counter.name} className="truncate text-[14px] font-medium leading-5">{counter.name}</span>
              {counter.address && <span dir="auto" title={counter.address} className={cn("text-[13px] leading-[18px] text-ink-secondary", unfolded ? "break-words" : "truncate")}>{counter.address}</span>}
              {unfolded && [counter.phone, ...(counter.hours ?? [])].map((line) => line && <span key={line} dir="auto" className="break-words text-[13px] leading-[18px] text-ink-tertiary">{line}</span>)}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

function CarRows({ card, openItem, unfolded, unfold }: Pick<CardProps<"cars">, "openItem" | "unfolded" | "unfold"> & { card: CarOffers }) {
  const total = t("cards.cars.all", { total: new Intl.NumberFormat(activeLocale()).format(card.cars.length) });
  return (
    <List label={labelOf(card)} lastRow={!unfolded && <MoreRow label={total} onOpen={() => { if (!openItem({ id: ALL, name: labelOf(card) })) unfold(); }} />}>
      {(unfolded ? card.cars : card.cars.slice(0, ROWS.folded)).map((car) => (
        <ListRow key={car.id} onOpen={() => openItem(itemOf(car))} title={car.name} line={companyOf(car)}
          picture={<Photo src={car.photo} fit="padded" missing={CarIcon} className="size-10 rounded-[6px] p-0.5 shadow-[0_0_0_0.5px_color-mix(in_srgb,var(--color-ink)_8%,transparent)]" />}>
          <span className="shrink-0 tabular-nums">{priceText(car)}</span>
        </ListRow>
      ))}
    </List>
  );
}

export function Card({ card, openItem, sendAsPerson, layout, unfolded, unfold }: CardProps<"cars", CarsLayout>) {
  const { form, tile, photo, body, companyShown, pricesOld } = layout;
  if ("counters" in card) return <CardRoot kind="cars"><CounterRows card={card} openItem={openItem} unfolded={unfolded} unfold={unfold} /></CardRoot>;
  const [first] = card.cars;
  const tiles = () => card.cars.map((car) => (
    <li key={car.id} style={{ width: tile }} className="flex shrink-0">
      <CarTile car={car} photoHeight={photo} bodyHeight={body} companyShown={companyShown} onOpen={() => openItem(itemOf(car))} />
    </li>
  ));
  return (
    <CardRoot kind="cars">
      {form === "row" && (
        <ItemRow onOpen={() => openItem(itemOf(first!))} title={first!.name} price={priceText(first!)}
          photo={<Photo src={first!.photo} fit="padded" missing={CarIcon} style={{ width: photo }} className="h-full" />}
          line={[companyOf(first!), whenOf(card)].filter(Boolean).join(" · ")} status={pricesOld ? t("cards.travel.pricesOld") : undefined} />
      )}
      {form === "single" && (
        <CarTile car={first!} photoHeight={photo} bodyHeight={body} companyShown onOpen={() => openItem(itemOf(first!))}>
          <span className="flex justify-end px-4 pb-4 pt-2.5"><RentButton car={first!} /></span>
        </CarTile>
      )}
      {form === "pair" && <ul role="list" aria-label={labelOf(card)} style={{ gap: GAP }} className="flex">{tiles()}</ul>}
      {form === "strip" && <Strip label={labelOf(card)} scrollStep={tile + GAP} arrowCentreY={photo / 2}>{tiles()}</Strip>}
      {form === "rows" && <CarRows card={card} openItem={openItem} unfolded={unfolded} unfold={unfold} />}
      {pricesOld && form !== "row" && <RefreshPrices message={t("cards.cars.refreshMessage")} sendAsPerson={sendAsPerson} className="mt-3" />}
    </CardRoot>
  );
}

function AllCars({ card, onPick }: { card: CarOffers; onPick(id: string): void }) {
  const companyShown = new Set(card.cars.map(companyOf)).size > 1;
  return (
    <ul role="list" aria-label={labelOf(card)} className="mx-auto grid max-w-[828px] grid-cols-2 gap-3 @[600px]:grid-cols-[repeat(auto-fill,minmax(176px,1fr))] @[600px]:gap-x-5 @[600px]:gap-y-7">
      {card.cars.map((car) => <li key={car.id} className="flex min-w-0"><CarTile car={car} companyShown={companyShown} onOpen={() => onPick(car.id)} /></li>)}
    </ul>
  );
}

function Page({ onBack, photo, children }: { onBack?: () => void; photo: ReactNode; children: ReactNode }) {
  return (
    <article className="mx-auto flex w-full min-w-0 max-w-[912px] flex-col gap-4">
      {onBack && <button type="button" onClick={onBack} className="ui-button ui-button-pill gap-1.5 self-start ps-2.5"><ArrowLeft size={16} aria-hidden="true" />{t("cards.cars.backToAll")}</button>}
      <div className="flex min-w-0 flex-col gap-4 @[640px]:grid @[640px]:grid-cols-[468fr_minmax(280px,380fr)] @[640px]:items-start @[640px]:gap-8">
        {photo}
        <div className="flex min-w-0 flex-col gap-4">{children}</div>
      </div>
    </article>
  );
}

function CarPage({ card, car, sendAsPerson, onBack }: { card: CarOffers; car: Car; sendAsPerson?(text: string): void; onBack?: () => void }) {
  const { perDay, total, dueAtCounter, seats, doors, bags, gearbox } = car;
  const number = new Intl.NumberFormat(activeLocale());
  const money = (price: typeof total) => price && moneyText(price, activeLocale());
  const source = (perDay ?? total ?? dueAtCounter)?.source;
  const facts: [string, string | undefined][] = [
    [t("cards.cars.fact.total"), perDay && money(total)],
    [t("cards.cars.fact.atCounter"), money(dueAtCounter)],
    [t("cards.cars.fact.pickUp"), card.pickUp && clockSpan(card.pickUp)],
    [t("cards.cars.fact.dropOff"), card.dropOff && clockSpan(card.dropOff)],
    [t("cards.cars.fact.seats"), seats === undefined ? undefined : number.format(seats)],
    [t("cards.cars.fact.doors"), doors === undefined ? undefined : number.format(doors)],
    [t("cards.cars.fact.bags"), bags === undefined ? undefined : number.format(bags)],
    [t("cards.cars.fact.gearbox"), gearbox && t(`cards.cars.gearbox.${gearbox}`)],
  ];
  const known = facts.filter((fact): fact is [string, string] => fact[1] !== undefined);
  return (
    <Page onBack={onBack} photo={<Photo src={car.photo} fit="padded" missing={CarIcon} className="aspect-[4/3] w-full rounded-[16px]" />}>
      <div className="flex min-w-0 flex-col gap-1">
        <SiteLine name={companyOf(car)} url={car.url} />
        <h2 dir="auto" className="break-words text-[26px] font-semibold leading-8">{car.name}</h2>
        {priceText(car) && <p className="mt-1 text-[22px] font-medium leading-7 tabular-nums">{priceText(car)}</p>}
      </div>
      <div className="flex flex-col gap-2">
        <RentButton car={car} className="ui-button-lg" />
        {sendAsPerson && arePricesOld([perDay, total, dueAtCounter]) && (
          <p className="flex min-w-0 flex-wrap items-center justify-between gap-x-2 text-[13px] leading-[18px] text-ink-secondary">
            {t("cards.travel.pricesOld")}<RefreshPrices message={t("cards.cars.refreshMessage")} sendAsPerson={sendAsPerson} className="-me-3" />
          </p>
        )}
      </div>
      {known.length > 0 && <Box><Facts>{known.map(([label, value]) => <Fact key={label} label={label}>{value}</Fact>)}</Facts></Box>}
      {source && <SourceLine source={source} />}
    </Page>
  );
}

function CounterPage({ counter }: { counter: Counter }) {
  const { name, url, address, phone, hours, rating } = counter;
  return (
    <Page photo={<Photo src={counter.photo} fit="cover" missing={MapPin} className="aspect-[4/3] w-full rounded-[16px]" />}>
      <div className="flex min-w-0 flex-col gap-1">
        <h2 dir="auto" className="break-words text-[26px] font-semibold leading-8">{name}</h2>
        {rating && <p className="flex items-center gap-1.5 text-[13px] leading-[18px] text-ink-secondary"><Score rating={rating} />{rating.count !== undefined && <span aria-hidden="true">{reviewsText(rating.count)}</span>}</p>}
      </div>
      {url && <button type="button" onClick={() => void openExternalLink(url)} className="ui-button ui-button-pill ui-button-lg gap-1.5">{t("cards.openPage")}<ExternalLink size={14} aria-hidden="true" /></button>}
      {(address || phone || hours) && (
        <Box>
          <Facts>
            {address && <Fact label={t("cards.cars.fact.address")}><span dir="auto" className="break-words">{address}</span></Fact>}
            {phone && <Fact label={t("cards.cars.fact.phone")}><span dir="ltr">{phone}</span></Fact>}
            {hours && <Fact label={t("cards.cars.fact.hours")}>{hours.map((line) => <span key={line} dir="auto" className="block break-words">{line}</span>)}</Fact>}
          </Facts>
        </Box>
      )}
      {rating && <SourceLine source={rating.source} />}
    </Page>
  );
}

export function Detail({ card, itemId, sendAsPerson }: DetailProps<"cars">) {
  const [picked, setPicked] = useState<string>();
  const shown = picked ?? itemId;
  const counter = "counters" in card ? card.counters.find(({ id }) => id === shown) : undefined;
  const car = "cars" in card ? card.cars.find(({ id }) => id === shown) : undefined;
  return (
    <CardRoot kind="cars" className="@container">
      {counter && <CounterPage counter={counter} />}
      {"cars" in card && (car
        ? <CarPage card={card} car={car} sendAsPerson={sendAsPerson} onBack={picked === undefined ? undefined : () => setPicked(undefined)} />
        : <AllCars card={card} onPick={setPicked} />)}
    </CardRoot>
  );
}
