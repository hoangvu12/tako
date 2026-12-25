import { activeLocale } from "@/lib/i18n";
import type { Product } from "../../../../../../packages/shared/cards/shopping";
import { moneyText } from "../../../../../../packages/shared/cards/read";
import { layoutByCount, ordinaryWidth, PAIR_GAP, pairColumn, type CountLayout } from "../frame/layout";
import { scoreText, STAR_GAP, STAR_SIZE } from "../frame/Score";
import type { CardLayout, CardSize } from "../view";

export interface ShoppingLayout extends CardLayout {
  form: CountLayout;
  tile: number;
  photo: number;
  priceLines: 1 | 2;
}

const SINGLE = 280;
const STRIP_TILE = 200;
const PHOTO_PER_WIDTH = { single: 210 / 280, pair: 120 / 156, strip: 240 / 200 };
export const BODY = 95;
export const LINE = 20;
const BODY_SIDES = 28;
export const GAP = PAIR_GAP;
const BUY_ROW = 58;
const VERDICT = 26;
export const ROWS = { width: 440, top: 4, row: 64, more: 52, folded: 5 };

export const priceText = ({ price }: Product): string | undefined => price && moneyText(price, activeLocale());

export function oldPriceText({ price, oldPrice }: Product): string | undefined {
  if (!price || !oldPrice || Math.round((1 - price.amount / oldPrice.amount) * 100) === 0) return undefined;
  return moneyText(oldPrice, activeLocale());
}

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

export const size: CardSize<"shopping", ShoppingLayout> = ({ verdict, products }, room) => {
  const form = layoutByCount(products.length);
  const most = ordinaryWidth(room);
  const above = verdict && form !== "single" ? VERDICT : 0;
  if (form === "rows") return { form, tile: 0, photo: 0, priceLines: 1, width: Math.min(ROWS.width, most), height: above + ROWS.top + ROWS.folded * ROWS.row + ROWS.more };
  const tile = form === "single" ? Math.min(SINGLE, most) : form === "pair" ? pairColumn(most) : Math.min(STRIP_TILE, room);
  const photo = Math.round(tile * PHOTO_PER_WIDTH[form]);
  const priceLines = products.some((product) => priceLineWidth(product) > tile - BODY_SIDES) ? 2 : 1;
  const tall = photo + BODY + (priceLines - 1) * LINE;
  if (form === "single") return { form, tile, photo, priceLines, width: tile, height: tall + BUY_ROW };
  return { form, tile, photo, priceLines, width: form === "pair" ? 2 * tile + GAP : room, height: above + tall };
};
