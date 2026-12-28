import { useState, type ReactNode } from "react";
import { MapPin } from "@/icons";
import { cn } from "@/lib/cn";
import { activeLocale, t } from "@/lib/i18n";
import type { Car, CarCounters, CarOffers, CarsCard, Counter } from "../../../../../../../packages/shared/cards/cars";
import { ActionRow } from "@/components/organisms/found-cards/frame/ActionRow";
import { Fact, Facts } from "@/components/organisms/found-cards/frame/Facts";
import { LIST_ROWS } from "@/components/organisms/found-cards/frame/layout";
import { List, ListRow, MoreRow, RowPhoto } from "@/components/organisms/found-cards/frame/List";
import { Photo } from "@/components/organisms/found-cards/frame/Photo";
import { Box, CardRoot } from "@/components/organisms/found-cards/frame/Shell";
import { SiteLine } from "@/components/organisms/found-cards/frame/SiteLine";
import { SourceLine } from "@/components/organisms/found-cards/frame/SourceLine";
import { Strip } from "@/components/organisms/found-cards/frame/Strip";
import { Tile, TileOpener } from "@/components/organisms/found-cards/frame/Tile";
import { PhotoRow, PhotoRows } from "@/components/organisms/found-cards/places/PhotoRows";
import { BookButton } from "@/components/organisms/found-cards/travel/BookButton";
import { ItemRow } from "@/components/organisms/found-cards/travel/ItemRow";
import { shortMoney } from "@/components/organisms/found-cards/travel/money";
import { OpenPage, Page, PagePhoto, PagePrice, PageTitle, RESULTS_GRID, Reviewed } from "@/components/organisms/found-cards/frame/Page";
import { KnownFacts, OldPrices } from "@/components/organisms/found-cards/travel/Page";
import { arePricesOld } from "@/components/organisms/found-cards/travel/prices";
import { RefreshPrices } from "@/components/organisms/found-cards/travel/RefreshPrices";
import { clockSpan } from "@/components/organisms/found-cards/travel/when";
import { ALL_ITEMS, type CardItem, type CardProps, type DetailProps } from "@/components/organisms/found-cards/view";
import { CarIcon } from "./CarIcon";
import { companyOf, GAP, priceText, type CarsLayout } from "./size";

const itemOf = ({ id, name, url }: Car | Counter): CardItem => ({ id, name, url });
const labelOf = ({ place }: CarsCard): string => place ? t("cards.cars.labelNear", { place }) : t("cards.cars.label");
const seatsText = (seats: number): string => seats === 1 ? t("cards.cars.seats.one") : t("cards.cars.seats", { count: seats });
const counterPriceText = ({ dueAtCounter }: Car): string | undefined => dueAtCounter && t("cards.cars.atCounter", { price: shortMoney(dueAtCounter) });
const whenOf = ({ pickUp, dropOff }: CarsCard): string | undefined => pickUp && clockSpan(pickUp, dropOff);

function CarTile({ car, photoHeight, bodyHeight, companyShown, onOpen, children }: { car: Car; photoHeight?: number; bodyHeight?: number; companyShown: boolean; onOpen: () => void; children?: ReactNode }) {
  const price = priceText(car);
  const atCounter = counterPriceText(car);
  return (
    <Tile className="w-full">
      <TileOpener onOpen={onOpen}>
        <Photo src={car.photo} fit="padded" missing={CarIcon} style={{ height: photoHeight }} className={cn("w-full", photoHeight === undefined && "aspect-[4/3]")} />
        <span style={{ height: bodyHeight }} className="flex w-full min-w-0 flex-col pb-[11px] pe-4 ps-3 pt-2.5">
          <span dir="auto" title={car.name} className="truncate text-body font-medium">{car.name}</span>
          <span className="mt-1 min-h-10 text-body text-ink-secondary">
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

function CounterRows({ card, openItem, unfolded, unfold }: Pick<CardProps<"cars">, "openItem" | "unfolded" | "unfold"> & { card: CarCounters }) {
  return (
    <PhotoRows label={t("cards.cars.counters")}>
      {card.counters.map((counter) => (
        <PhotoRow key={counter.id} onOpen={() => { if (!openItem(itemOf(counter))) unfold(); }} photo={counter.photo} missing={MapPin} rating={counter.rating} name={counter.name}>
          {counter.address && <span dir="auto" title={counter.address} className={cn("text-label text-ink-secondary", unfolded ? "break-words" : "truncate")}>{counter.address}</span>}
          {unfolded && [counter.phone, ...(counter.hours ?? [])].map((line) => line && <span key={line} dir="auto" className="break-words text-label text-ink-tertiary">{line}</span>)}
        </PhotoRow>
      ))}
    </PhotoRows>
  );
}

function CarRows({ card, openItem, unfolded, unfold }: Pick<CardProps<"cars">, "openItem" | "unfolded" | "unfold"> & { card: CarOffers }) {
  const total = t("cards.cars.all", { total: new Intl.NumberFormat(activeLocale()).format(card.cars.length) });
  return (
    <List label={labelOf(card)} lastRow={!unfolded && <MoreRow label={total} onOpen={() => { if (!openItem({ id: ALL_ITEMS, name: labelOf(card) })) unfold(); }} />}>
      {(unfolded ? card.cars : card.cars.slice(0, LIST_ROWS.folded)).map((car) => (
        <ListRow key={car.id} onOpen={() => openItem(itemOf(car))} title={car.name} line={companyOf(car)}
          picture={<RowPhoto src={car.photo} fit="padded" missing={CarIcon} className="p-0.5" />}>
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
          <ActionRow><BookButton label={t("cards.cars.rent")} url={first!.url} /></ActionRow>
        </CarTile>
      )}
      {form === "pair" && <ul role="list" aria-label={labelOf(card)} style={{ gap: GAP }} className="flex">{tiles()}</ul>}
      {form === "strip" && <Strip label={labelOf(card)} scrollStep={tile + GAP} arrowCentreY={photo / 2}>{tiles()}</Strip>}
      {form === "rows" && <CarRows card={card} openItem={openItem} unfolded={unfolded} unfold={unfold} />}
      {pricesOld && form !== "row" && <RefreshPrices message={t("cards.cars.refreshMessage")} sendAsPerson={sendAsPerson} />}
    </CardRoot>
  );
}

function AllCars({ card, onPick }: { card: CarOffers; onPick(id: string): void }) {
  const companyShown = new Set(card.cars.map(companyOf)).size > 1;
  return (
    <ul role="list" aria-label={labelOf(card)} className={RESULTS_GRID}>
      {card.cars.map((car) => <li key={car.id} className="flex min-w-0"><CarTile car={car} companyShown={companyShown} onOpen={() => onPick(car.id)} /></li>)}
    </ul>
  );
}

function CarPage({ card, car, sendAsPerson, onBack }: { card: CarOffers; car: Car; sendAsPerson?(text: string): void; onBack?: () => void }) {
  const { perDay, total, dueAtCounter, seats, doors, bags, gearbox } = car;
  const number = new Intl.NumberFormat(activeLocale());
  const source = (perDay ?? total ?? dueAtCounter)?.source;
  return (
    <Page back={onBack && { label: t("cards.cars.backToAll"), go: onBack }} photo={<PagePhoto src={car.photo} fit="padded" missing={CarIcon} />}>
      <div className="flex min-w-0 flex-col gap-1">
        <SiteLine name={companyOf(car)} url={car.url} />
        <PageTitle>{car.name}</PageTitle>
        {priceText(car) && <PagePrice className="mt-1">{priceText(car)}</PagePrice>}
      </div>
      <div className="flex flex-col gap-2">
        <BookButton label={t("cards.cars.rent")} url={car.url} />
        {sendAsPerson && arePricesOld([perDay, total, dueAtCounter]) && <OldPrices message={t("cards.cars.refreshMessage")} sendAsPerson={sendAsPerson} />}
      </div>
      <KnownFacts facts={[
        [t("cards.cars.fact.total"), perDay && total && shortMoney(total)],
        [t("cards.cars.fact.atCounter"), dueAtCounter && shortMoney(dueAtCounter)],
        [t("cards.cars.fact.pickUp"), card.pickUp && clockSpan(card.pickUp)],
        [t("cards.cars.fact.dropOff"), card.dropOff && clockSpan(card.dropOff)],
        [t("cards.cars.fact.seats"), seats === undefined ? undefined : number.format(seats)],
        [t("cards.cars.fact.doors"), doors === undefined ? undefined : number.format(doors)],
        [t("cards.cars.fact.bags"), bags === undefined ? undefined : number.format(bags)],
        [t("cards.cars.fact.gearbox"), gearbox && t(`cards.cars.gearbox.${gearbox}`)],
      ]} />
      {source && <SourceLine source={source} />}
    </Page>
  );
}

function CounterPage({ counter }: { counter: Counter }) {
  const { name, url, address, phone, hours, rating } = counter;
  return (
    <Page photo={<PagePhoto src={counter.photo} fit="cover" missing={MapPin} />}>
      <div className="flex min-w-0 flex-col gap-1">
        <PageTitle>{name}</PageTitle>
        {rating && <Reviewed rating={rating} />}
      </div>
      {url && <OpenPage url={url} />}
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
