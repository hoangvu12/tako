import { useState } from "react";
import { ExternalLink, Image as ImageIcon } from "@/icons";
import { openExternalLink } from "@/lib/app-links";
import { cn } from "@/lib/cn";
import { activeLocale, t } from "@/lib/i18n";
import type { Product } from "../../../../../../packages/shared/cards/shopping";
import { moneyText } from "../../../../../../packages/shared/cards/read";
import type { CardProps, DetailProps } from "../view";

const storeOf = ({ store, url }: Product): string => store ?? new URL(url).hostname.replace(/^www\./, "");

function Photo({ src, className }: { src?: string; className: string }) {
  const [failed, setFailed] = useState(false);
  return (
    <span className={cn("flex items-center justify-center overflow-hidden bg-(--card-fill)", className)}>
      {src && !failed
        ? <img src={src} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" draggable={false} onError={() => setFailed(true)} className="size-full object-contain" />
        : <ImageIcon size={18} aria-hidden="true" className="text-ink-tertiary" />}
    </span>
  );
}

function Price({ product: { price, oldPrice } }: { product: Product }) {
  if (!price) return null;
  return (
    <span className="tabular-nums">
      {moneyText(price, activeLocale())}
      {oldPrice && <>{" "}<s aria-label={t("cards.shopping.oldPrice", { price: moneyText(oldPrice, activeLocale()) })} className="text-ink-tertiary">{moneyText(oldPrice, activeLocale())}</s></>}
    </span>
  );
}

function Score({ rating }: Pick<Product, "rating">) {
  if (!rating) return null;
  const score = rating.value.toFixed(1);
  return <span role="img" aria-label={t("cards.rating", { score })} className="tabular-nums">★ {score}</span>;
}

function Tile({ product, onOpen }: { product: Product; onOpen: () => void }) {
  const { title, photo, note, price, rating } = product;
  const aside = note ?? <Score rating={rating} />;
  return (
    <button type="button" onClick={onOpen}
      className="flex h-[335px] w-[200px] cursor-pointer flex-col overflow-hidden rounded-[22px] bg-panel text-start text-ink hover:bg-ink/[0.08] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-focus">
      <Photo src={photo} className="h-60 w-full shrink-0" />
      <span className="flex w-full min-w-0 flex-1 flex-col pb-2.5 pe-4 ps-3 pt-2.5">
        <span dir="auto" className="truncate text-[14px] font-medium leading-5">{title}</span>
        <span className="mt-0.5 truncate text-[14px] leading-5 text-ink-secondary">
          <Price product={product} />{price && (note || rating) && " · "}{aside}
        </span>
        <span dir="auto" className="mt-auto truncate text-[13px] leading-[18px] text-ink-tertiary">{storeOf(product)}</span>
      </span>
    </button>
  );
}

export function Card({ card: { verdict, products }, openItem }: CardProps<"shopping">) {
  return (
    <div data-card="shopping" className="w-full min-w-0">
      {verdict && <p dir="auto" className="mb-2 truncate text-[13px] leading-[18px] text-ink-tertiary">{verdict}</p>}
      <ul role="list" aria-label={t("cards.shopping.label")} className="flex gap-3 overflow-x-auto [scrollbar-width:none]">
        {products.map((product) => (
          <li key={product.id} className="shrink-0">
            <Tile product={product} onOpen={() => openItem({ id: product.id, name: product.title, url: product.url })} />
          </li>
        ))}
      </ul>
    </div>
  );
}

const BUTTON = "inline-flex h-9 items-center justify-center gap-1.5 rounded-full px-4 text-[14px] font-medium leading-5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus";

export function Detail({ card, itemId, sendAsPerson }: DetailProps<"shopping">) {
  const product = card.products.find(({ id }) => id === itemId)!;
  const { title, url, photo, note, price, rating } = product;
  const source = price?.source ?? rating?.source;
  const order = { item: title, store: storeOf(product) };
  const buy = price ? t("cards.shopping.buyMessage", { ...order, price: moneyText(price, activeLocale()) }) : t("cards.shopping.buyMessageNoPrice", order);
  return (
    <article className="flex min-w-0 flex-col gap-3 text-ink">
      <Photo src={photo} className="aspect-[4/3] w-full rounded-[16px]" />
      <div className="flex min-w-0 flex-col gap-1">
        <h2 dir="auto" className="break-words text-[17px] font-semibold leading-6">{title}</h2>
        <p dir="auto" className="text-[14px] leading-5 text-ink-secondary">{storeOf(product)}</p>
        {rating && <p className="text-[14px] leading-5 text-ink-secondary">
          <Score rating={rating} />{rating.count !== undefined && ` · ${rating.count === 1 ? t("cards.reviews.one") : t("cards.reviews", { count: new Intl.NumberFormat(activeLocale()).format(rating.count) })}`}
        </p>}
        {price && <p className="text-[17px] font-medium leading-6"><Price product={product} /></p>}
        {note && <p dir="auto" className="text-[14px] leading-5">{note}</p>}
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => sendAsPerson(`${buy}\n${url}`)} className={cn(BUTTON, "bg-ink text-app hover:opacity-90")}>{t("cards.shopping.buy")}</button>
        <button type="button" onClick={() => void openExternalLink(url)} className={cn(BUTTON, "bg-ink/[0.06] hover:bg-ink/[0.1]")}>
          {t("cards.openPage")}<ExternalLink size={14} aria-hidden="true" />
        </button>
      </div>
      {source && <p className="text-[12px] leading-4 text-ink-tertiary">{t("cards.readOn", { site: source.name, time: new Date(source.readAt).toLocaleString(activeLocale(), { dateStyle: "medium", timeStyle: "short" }) })}</p>}
    </article>
  );
}
