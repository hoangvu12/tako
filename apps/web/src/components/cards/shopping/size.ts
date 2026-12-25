import { activeLocale } from "@/lib/i18n";
import type { Product, ShoppingCard } from "../../../../../../packages/shared/cards/shopping";
import { moneyText } from "../../../../../../packages/shared/cards/read";
import { scoreText, STAR_GAP, STAR_SIZE } from "../frame/Score";
import type { CardSize } from "../view";

export type Form = "single" | "pair" | "strip" | "rows";
export type TileForm = Exclude<Form, "rows">;

export const TILE: Record<TileForm, { width: number; photo: number }> = {
  single: { width: 280, photo: 210 },
  pair: { width: 156, photo: 120 },
  strip: { width: 200, photo: 240 },
};
export const BODY = 95;
export const LINE = 20;
export const BODY_SIDES = 28;
export const GAP = 12;
export const BUY_ROW = 58;
export const VERDICT = 26;
export const ROWS = { width: 440, top: 4, row: 64, more: 52, folded: 5 };

export const formOf = ({ products }: ShoppingCard): Form => products.length === 1 ? "single" : products.length === 2 ? "pair" : products.length <= 8 ? "strip" : "rows";

export const priceText = ({ price }: Product): string | undefined => price && moneyText(price, activeLocale());
export const oldPriceText = ({ oldPrice }: Product): string | undefined => oldPrice && moneyText(oldPrice, activeLocale());

let pen: CanvasRenderingContext2D | null | undefined;

function widthOf(text: string): number {
  pen ??= document.createElement("canvas").getContext("2d");
  if (!pen) return 0;
  pen.font = `14px ${getComputedStyle(document.body).fontFamily}`;
  return pen.measureText(text).width;
}

function priceLineWidth(product: Product): number {
  const money = [priceText(product), oldPriceText(product)].filter(Boolean).join(" ");
  const aside = product.note ?? (product.rating && scoreText(product.rating.value));
  const words = [money, aside].filter(Boolean).join(" · ");
  return widthOf(words) + (aside !== undefined && product.note === undefined ? STAR_SIZE + STAR_GAP : 0);
}

/** How many lines the price line of every tile takes: two as soon as one product's does not fit on one. */
export function priceLines(card: ShoppingCard, form: TileForm): 1 | 2 {
  const room = TILE[form].width - BODY_SIDES;
  return card.products.some((product) => priceLineWidth(product) > room) ? 2 : 1;
}

export const size: CardSize<"shopping"> = (card) => {
  const form = formOf(card);
  const verdict = card.verdict && form !== "single" ? VERDICT : 0;
  if (form === "rows") return { width: ROWS.width, height: verdict + ROWS.top + ROWS.folded * ROWS.row + ROWS.more };
  const tile = TILE[form].photo + BODY + (priceLines(card, form) - 1) * LINE;
  if (form === "single") return { width: TILE.single.width, height: tile + BUY_ROW };
  return { width: form === "pair" ? 2 * TILE.pair.width + GAP : "100%", height: verdict + tile };
};
