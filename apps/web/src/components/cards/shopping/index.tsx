import { useState, type ReactNode } from "react";
import { ArrowLeft, ExternalLink } from "@/icons";
import { openExternalLink } from "@/lib/app-links";
import { cn } from "@/lib/cn";
import { activeLocale, t } from "@/lib/i18n";
import type { Product } from "../../../../../../packages/shared/cards/shopping";
import { List, ListRow, MoreRow } from "../frame/List";
import { Photo } from "../frame/Photo";
import { ReadLine } from "../frame/ReadLine";
import { Score } from "../frame/Score";
import { CardRoot } from "../frame/Shell";
import { SiteLine, siteOf } from "../frame/SiteLine";
import { Strip } from "../frame/Strip";
import { Tile, TileOpener } from "../frame/Tile";
import type { CardItem, CardProps, DetailProps } from "../view";
import { BODY, formOf, GAP, LINE, oldPriceText, priceLines, priceText, ROWS, TILE, type TileForm } from "./size";

const ALL = "all";

const storeOf = ({ store, url }: Product): string => store ?? siteOf(url);
const itemOf = ({ id, title, url }: Product): CardItem => ({ id, name: title, url });

function buyMessage(product: Product): string {
  const order = { item: product.title, store: storeOf(product) };
  const price = priceText(product);
  return `${price ? t("cards.shopping.buyMessage", { ...order, price }) : t("cards.shopping.buyMessageNoPrice", order)}\n${product.url}`;
}

function OldPrice({ product }: { product: Product }) {
  const old = oldPriceText(product);
  return old && <>{" "}<s aria-label={t("cards.shopping.oldPrice", { price: old })} className="text-ink-tertiary">{old}</s></>;
}

function Badge({ children }: { children: string }) {
  return <span dir="auto" className="absolute start-2 top-2 max-w-[calc(100%-16px)] truncate rounded-full bg-[#000000a3] px-2 text-[12px] font-semibold leading-[22px] text-white backdrop-blur-[4px]">{children}</span>;
}

const PHOTO_SHAPE: Record<TileForm, string> = { single: "aspect-[280/210]", pair: "aspect-[156/120]", strip: "aspect-[200/240]" };

function ProductTile({ product, form, lines, onOpen, children }: { product: Product; form: TileForm; lines: 1 | 2; onOpen: () => void; children?: ReactNode }) {
  const { title, photo, note, badge, rating } = product;
  const price = priceText(product);
  return (
    <Tile className="w-full">
      <TileOpener onOpen={onOpen}>
        <span className="relative block w-full">
          <Photo src={photo} fit="whole" className={cn("w-full", PHOTO_SHAPE[form])} />
          {badge && <Badge>{badge}</Badge>}
        </span>
        <span style={{ height: BODY + (lines - 1) * LINE }} className="flex w-full min-w-0 flex-col pb-2.5 pe-4 ps-3 pt-2.5">
          <span dir="auto" title={title} className="truncate text-[14px] font-medium leading-5">{title}</span>
          <span dir="auto" className={cn("mt-1 text-[14px] leading-5 text-ink-secondary", lines === 2 ? "line-clamp-2" : "truncate")}>
            {price}<OldPrice product={product} />{price && (note || rating) && " · "}{note ?? (rating && <Score value={rating.value} />)}
          </span>
          <SiteLine name={storeOf(product)} url={product.url} className="mt-auto" />
        </span>
      </TileOpener>
      {children}
    </Tile>
  );
}

function BuyButton({ product, sendAsPerson, className }: { product: Product; sendAsPerson(text: string): void; className: string }) {
  return (
    <button type="button" onClick={() => sendAsPerson(buyMessage(product))}
      className={cn("relative inline-flex cursor-pointer items-center justify-center rounded-full bg-ink text-[14px] font-medium leading-5 text-app outline-none hover:opacity-90 focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2 focus-visible:ring-offset-card touch:after:absolute touch:after:inset-x-0 touch:after:-inset-y-1.5", className)}>
      {t("cards.shopping.buy")}
    </button>
  );
}

function Rows({ products, openItem }: { products: Product[]; openItem(item: CardItem): boolean }) {
  const [unfolded, setUnfolded] = useState(false);
  const total = t("cards.shopping.all", { total: new Intl.NumberFormat(activeLocale()).format(products.length) });
  return (
    <List label={t("cards.shopping.label")} more={!unfolded && <MoreRow label={total} onOpen={() => { if (!openItem({ id: ALL, name: total })) setUnfolded(true); }} />}>
      {(unfolded ? products : products.slice(0, ROWS.folded)).map((product) => (
        <ListRow key={product.id} onOpen={() => openItem(itemOf(product))} title={product.title} line={storeOf(product)}
          picture={<Photo src={product.photo} fit="whole" className="size-10 rounded-[6px] shadow-[0_0_0_0.5px_color-mix(in_srgb,var(--color-ink)_8%,transparent)]" />}>
          {product.badge && <span dir="auto" className="max-w-24 truncate text-[12px] font-semibold leading-4">{product.badge}</span>}
          <span className="tabular-nums">{priceText(product)}<OldPrice product={product} /></span>
        </ListRow>
      ))}
    </List>
  );
}

export function Card({ card, openItem, sendAsPerson }: CardProps<"shopping">) {
  const { verdict, products } = card;
  const form = formOf(card);
  const tiles = form === "rows" ? null : products.map((product) => (
    <li key={product.id} style={{ width: TILE[form].width }} className="flex shrink-0">
      <ProductTile product={product} form={form} lines={priceLines(card, form)} onOpen={() => openItem(itemOf(product))} />
    </li>
  ));
  return (
    <CardRoot kind="shopping">
      {verdict && form !== "single" && <p dir="auto" title={verdict} className="mb-2 truncate text-[13px] leading-[18px] text-ink-tertiary">{verdict}</p>}
      {form === "single" && (
        <div style={{ width: TILE.single.width }}>
          <ProductTile product={products[0]!} form="single" lines={priceLines(card, "single")} onOpen={() => openItem(itemOf(products[0]!))}>
            <span className="flex justify-end px-4 pb-4 pt-2.5"><BuyButton product={products[0]!} sendAsPerson={sendAsPerson} className="h-8 px-3" /></span>
          </ProductTile>
        </div>
      )}
      {form === "pair" && <ul role="list" aria-label={t("cards.shopping.label")} style={{ gap: GAP }} className="flex">{tiles}</ul>}
      {form === "strip" && <Strip label={t("cards.shopping.label")} step={TILE.strip.width + GAP} arrowAt={TILE.strip.photo / 2}>{tiles}</Strip>}
      {form === "rows" && <Rows products={products} openItem={openItem} />}
    </CardRoot>
  );
}

function Results({ products, onPick }: { products: Product[]; onPick(id: string): void }) {
  return (
    <ul role="list" aria-label={t("cards.shopping.label")} className="grid grid-cols-[repeat(auto-fill,minmax(156px,1fr))] gap-3 p-1">
      {products.map((product) => <li key={product.id} className="flex min-w-0"><ProductTile product={product} form="pair" lines={2} onOpen={() => onPick(product.id)} /></li>)}
    </ul>
  );
}

function ProductPage({ product, sendAsPerson, onBack }: { product: Product; sendAsPerson(text: string): void; onBack?: () => void }) {
  const { title, url, photo, note, rating } = product;
  const source = product.price?.source ?? rating?.source;
  const reviews = rating?.count === undefined ? undefined : rating.count === 1 ? t("cards.reviews.one") : t("cards.reviews", { count: new Intl.NumberFormat(activeLocale()).format(rating.count) });
  const quiet = "inline-flex h-10 cursor-pointer items-center justify-center gap-1.5 rounded-full bg-ink/[0.06] px-4 text-[14px] font-medium leading-5 outline-none hover:bg-ink/[0.1] focus-visible:ring-2 focus-visible:ring-focus";
  return (
    <article className="flex min-w-0 flex-col gap-4">
      {onBack && <button type="button" onClick={onBack} className={cn(quiet, "h-9 self-start ps-3")}><ArrowLeft size={16} aria-hidden="true" />{t("cards.shopping.backToAll")}</button>}
      <Photo src={photo} fit="whole" className="aspect-[4/3] w-full rounded-[16px]" />
      <div className="flex min-w-0 flex-col gap-1">
        <div className="flex min-w-0 items-center justify-between gap-3">
          <SiteLine name={storeOf(product)} url={url} />
          {rating && <span className="flex shrink-0 items-center gap-1.5 text-[13px] leading-[18px] text-ink-secondary"><Score value={rating.value} />{reviews && <span>{reviews}</span>}</span>}
        </div>
        <h2 dir="auto" className="break-words text-[26px] font-semibold leading-8">{title}</h2>
        {note && <p dir="auto" className="text-[13px] leading-[18px] text-ink-secondary">{note}</p>}
        {product.price && <p className="mt-1 text-[22px] font-medium leading-7 tabular-nums">{priceText(product)}<span className="text-[17px] leading-6"><OldPrice product={product} /></span></p>}
      </div>
      <div className="flex flex-col gap-2">
        <BuyButton product={product} sendAsPerson={sendAsPerson} className="h-10 px-4" />
        <button type="button" onClick={() => void openExternalLink(url)} className={quiet}>{t("cards.openPage")}<ExternalLink size={14} aria-hidden="true" /></button>
      </div>
      {source && <ReadLine source={source} />}
    </article>
  );
}

export function Detail({ card, itemId, sendAsPerson }: DetailProps<"shopping">) {
  const [picked, setPicked] = useState<string>();
  const product = card.products.find(({ id }) => id === (picked ?? itemId));
  return (
    <CardRoot kind="shopping">
      {product
        ? <ProductPage product={product} sendAsPerson={sendAsPerson} onBack={picked === undefined ? undefined : () => setPicked(undefined)} />
        : <Results products={card.products} onPick={setPicked} />}
    </CardRoot>
  );
}
