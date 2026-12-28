import { useState, type ReactNode } from "react";
import { cn } from "@/lib/cn";
import { activeLocale, t } from "@/lib/i18n";
import { siteOf } from "../../../../../../../packages/shared/cards/card";
import type { Product } from "../../../../../../../packages/shared/cards/shopping";
import { List, ListRow, MoreRow } from "@/components/organisms/found-cards/frame/List";
import { OpenPage, Page, PageTitle, RESULTS_GRID } from "@/components/organisms/found-cards/frame/Page";
import { Photo } from "@/components/organisms/found-cards/frame/Photo";
import { reviewsText } from "@/components/organisms/found-cards/frame/rating";
import { SourceLine } from "@/components/organisms/found-cards/frame/SourceLine";
import { Score } from "@/components/organisms/found-cards/frame/Score";
import { CardRoot } from "@/components/organisms/found-cards/frame/Shell";
import { SiteLine } from "@/components/organisms/found-cards/frame/SiteLine";
import { Strip } from "@/components/organisms/found-cards/frame/Strip";
import { Tile, TileOpener } from "@/components/organisms/found-cards/frame/Tile";
import type { CardItem, CardProps, DetailProps } from "@/components/organisms/found-cards/view";
import { BODY, GAP, LINE, oldPriceText, priceText, ROWS, type ShoppingLayout } from "./size";

const ALL = "all";

const storeOf = ({ store, url }: Product): string => store ?? siteOf(url);
const itemOf = ({ id, title, url }: Product): CardItem => ({ id, name: title, url });

function askMessage(product: Product): string {
  const order = { item: product.title, store: storeOf(product) };
  const price = priceText(product);
  const ask = product.soldOut ? t("cards.shopping.notifyMessage", order) : price ? t("cards.shopping.buyMessage", { ...order, price }) : t("cards.shopping.buyMessageNoPrice", order);
  return `${ask}\n${product.url}`;
}

function OldPrice({ product }: { product: Product }) {
  const old = oldPriceText(product);
  return old && <>{" "}<s aria-label={t("cards.shopping.oldPrice", { price: old })} className="text-ink-tertiary">{old}</s></>;
}

function Badge({ children }: { children: string }) {
  return <span dir="auto" className="absolute start-2 top-2 max-w-[calc(100%-16px)] truncate rounded-full bg-[#00000073] px-2 text-[12px] font-semibold leading-[22px] text-white backdrop-blur-[4px]">{children}</span>;
}

function ProductTile({ product, photoHeight, priceLines, onOpen, children }: { product: Product; photoHeight?: number; priceLines: 1 | 2; onOpen: () => void; children?: ReactNode }) {
  const { title, photo, note, badge, rating } = product;
  const price = priceText(product);
  return (
    <Tile className="w-full">
      <TileOpener onOpen={onOpen}>
        <span className="relative block w-full">
          <Photo src={photo} fit="whole" style={{ height: photoHeight }} className={cn("w-full", photoHeight === undefined && "aspect-[156/120]")} />
          {badge && <Badge>{badge}</Badge>}
        </span>
        <span style={{ height: BODY + (priceLines - 1) * LINE }} className="flex w-full min-w-0 flex-col pb-2.5 pe-4 ps-3 pt-2.5">
          <span dir="auto" title={title} className="truncate text-[14px] font-medium leading-5">{title}</span>
          <span dir="auto" className={cn("mt-1 text-[14px] leading-5 text-ink-secondary", priceLines === 2 ? "line-clamp-2" : "truncate")}>
            {price}<OldPrice product={product} />{price && (note || rating) && " · "}{note ?? (rating && <Score rating={rating} />)}
          </span>
          <SiteLine name={storeOf(product)} url={product.url} className="mt-auto" />
        </span>
      </TileOpener>
      {children}
    </Tile>
  );
}

function BuyButton({ product, sendAsPerson, className }: { product: Product; sendAsPerson?(text: string): void; className?: string }) {
  return (
    <button type="button" disabled={!sendAsPerson} onClick={() => sendAsPerson?.(askMessage(product))}
      className={cn("ui-button ui-button-primary ui-button-pill relative font-medium touch:after:absolute touch:after:inset-x-0 touch:after:-inset-y-1.5", className)}>
      {t(product.soldOut ? "cards.shopping.notify" : "cards.shopping.buy")}
    </button>
  );
}

function Rows({ products, openItem, unfolded, unfold }: Pick<CardProps<"shopping">, "openItem" | "unfolded" | "unfold"> & { products: Product[] }) {
  const total = t("cards.shopping.all", { total: new Intl.NumberFormat(activeLocale()).format(products.length) });
  return (
    <List label={t("cards.shopping.label")} lastRow={!unfolded && <MoreRow label={total} onOpen={() => { if (!openItem({ id: ALL, name: total })) unfold(); }} />}>
      {(unfolded ? products : products.slice(0, ROWS.folded)).map((product) => (
        <ListRow key={product.id} onOpen={() => openItem(itemOf(product))} title={product.title} line={storeOf(product)}
          picture={<Photo src={product.photo} fit="whole" className="size-10 rounded-[6px] shadow-[0_0_0_0.5px_color-mix(in_srgb,var(--color-ink)_8%,transparent)]" />}>
          {product.badge && <span dir="auto" className="hidden min-w-0 truncate px-2 text-[12px] font-semibold leading-[22px] @[360px]:inline">{product.badge}</span>}
          <span className="shrink-0 tabular-nums">{priceText(product)}<span className="hidden @[360px]:inline"><OldPrice product={product} /></span></span>
        </ListRow>
      ))}
    </List>
  );
}

export function Card({ card: { verdict, products }, openItem, sendAsPerson, layout, unfolded, unfold }: CardProps<"shopping", ShoppingLayout>) {
  const { form, tile, photo, priceLines } = layout;
  const tiles = () => products.map((product) => (
    <li key={product.id} style={{ width: tile }} className="flex shrink-0">
      <ProductTile product={product} photoHeight={photo} priceLines={priceLines} onOpen={() => openItem(itemOf(product))} />
    </li>
  ));
  return (
    <CardRoot kind="shopping">
      {verdict && form !== "single" && <p dir="auto" title={verdict} className="mb-2 truncate text-[13px] leading-[18px] text-ink-tertiary">{verdict}</p>}
      {form === "single" && (
        <ProductTile product={products[0]!} photoHeight={photo} priceLines={priceLines} onOpen={() => openItem(itemOf(products[0]!))}>
          <span className="flex justify-end px-4 pb-4 pt-2.5"><BuyButton product={products[0]!} sendAsPerson={sendAsPerson} /></span>
        </ProductTile>
      )}
      {form === "pair" && <ul role="list" aria-label={t("cards.shopping.label")} style={{ gap: GAP }} className="flex">{tiles()}</ul>}
      {form === "strip" && <Strip label={t("cards.shopping.label")} scrollStep={tile + GAP} arrowCentreY={photo / 2}>{tiles()}</Strip>}
      {form === "rows" && <Rows products={products} openItem={openItem} unfolded={unfolded} unfold={unfold} />}
    </CardRoot>
  );
}

function Results({ products, onPick }: { products: Product[]; onPick(id: string): void }) {
  return (
    <ul role="list" aria-label={t("cards.shopping.label")} className={RESULTS_GRID}>
      {products.map((product) => <li key={product.id} className="flex min-w-0"><ProductTile product={product} priceLines={2} onOpen={() => onPick(product.id)} /></li>)}
    </ul>
  );
}

function ProductPage({ product, sendAsPerson, onBack }: { product: Product; sendAsPerson?(text: string): void; onBack?: () => void }) {
  const { title, url, photo, note, rating } = product;
  const source = product.price?.source ?? rating?.source;
  return (
    <Page back={onBack && { label: t("cards.shopping.backToAll"), go: onBack }} photo={<Photo src={photo} fit="whole" className="aspect-[4/3] w-full rounded-[16px]" />}>
      <div className="flex min-w-0 flex-col gap-1">
        <div className="flex min-w-0 items-center justify-between gap-3">
          <SiteLine name={storeOf(product)} url={url} />
          {rating && <span className="flex shrink-0 items-center gap-1.5 text-[13px] leading-[18px] text-ink-secondary"><Score rating={rating} />{rating.count !== undefined && <span aria-hidden="true">{reviewsText(rating.count)}</span>}</span>}
        </div>
        <PageTitle>{title}</PageTitle>
        {note && <p dir="auto" className="text-[13px] leading-[18px] text-ink-secondary">{note}</p>}
        {product.price && <p className="mt-1 text-[22px] font-medium leading-7 tabular-nums">{priceText(product)}<span className="text-[17px] leading-6"><OldPrice product={product} /></span></p>}
      </div>
      <div className="flex flex-col gap-2">
        {sendAsPerson && <BuyButton product={product} sendAsPerson={sendAsPerson} className="ui-button-lg" />}
        <OpenPage url={url} />
      </div>
      {source && <SourceLine source={source} />}
    </Page>
  );
}

export function Detail({ card, itemId, sendAsPerson }: DetailProps<"shopping">) {
  const [picked, setPicked] = useState<string>();
  const product = card.products.find(({ id }) => id === (picked ?? itemId));
  return (
    <CardRoot kind="shopping" className="@container">
      {product
        ? <ProductPage product={product} sendAsPerson={sendAsPerson} onBack={picked === undefined ? undefined : () => setPicked(undefined)} />
        : <Results products={card.products} onPick={setPicked} />}
    </CardRoot>
  );
}
