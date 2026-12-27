// Purchases and other money moves (checkout, payment, booking, subscribing, sending money): the order summary a bot
// shows on the "Confirm purchase" card, and how the harness recognises such a step in an app tool or on a web page.
// Security: below Full access a purchase waits for the person's tap.

import { cleanedName, wholeWords } from "./words-in-names.ts";

/** One line of an order. */
export interface PurchaseItem {
  name: string;
  quantity: number;
  /** As the shop shows it, currency included ("$12.99"). */
  price?: string;
}

/** What the "Confirm purchase" card shows. Money is written as the shop shows it. */
export interface PurchaseSummary {
  /** The shop, airline, service or person paid. */
  merchant: string;
  items: PurchaseItem[];
  /** The amount charged, shipping and tax included. */
  total: string;
  shipping?: string;
  /** Masked: "Visa ending 4242". */
  paymentMethod?: string;
  address?: string;
  delivery?: string;
  url?: string;
  /** Booking, subscription or money transfer rather than an order of goods. */
  kind?: "order" | "booking" | "subscription" | "payment";
}

/** On a card that holds a purchase. `recorded`: the person said in their own words to go ahead without asking, so the
 * card is the receipt and was never waited on. */
export interface PurchaseCardField {
  purchase?: PurchaseSummary & { recorded?: true };
}

const MAX_ITEMS = 30;
const text = (value: unknown, max: number): string | undefined =>
  typeof value === "string" && value.trim() ? value.trim().slice(0, max) : undefined;
const isRecord = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === "object" && !Array.isArray(value);

/** A full card number (13 to 19 digits, spaces or dashes allowed) is cut to its last four. */
export function maskPaymentMethod(value: string): string {
  return value.replace(/\b(?:\d[ -]?){9,15}(\d{4})\b/gu, "•••• $1");
}

export function parsePurchaseSummary(value: unknown): { ok: true; value: PurchaseSummary } | { ok: false; error: string } {
  if (!isRecord(value)) return { ok: false, error: "summary: give the order summary as an object." };
  const merchant = text(value.merchant, 120);
  const total = text(value.total, 60);
  if (!merchant) return { ok: false, error: "summary.merchant: name the shop or who is paid." };
  if (!total) return { ok: false, error: "summary.total: give the total charged, shipping and tax included, as the shop shows it." };
  const rawItems = Array.isArray(value.items) ? value.items : [];
  if (!rawItems.length) return { ok: false, error: "summary.items: list what is bought, each with name and quantity." };
  if (rawItems.length > MAX_ITEMS) return { ok: false, error: `summary.items: at most ${MAX_ITEMS}; group similar things into one item so that everything bought is listed.` };
  const items: PurchaseItem[] = [];
  for (const raw of rawItems) {
    if (!isRecord(raw)) return { ok: false, error: "summary.items: each item is {name, quantity, price?}." };
    const name = text(raw.name, 200);
    const quantity = raw.quantity === undefined ? 1 : raw.quantity;
    if (!name || typeof quantity !== "number" || !Number.isInteger(quantity) || quantity < 1 || quantity > 10_000) {
      return { ok: false, error: "summary.items: each item needs a name and a whole-number quantity of at least 1." };
    }
    const price = text(raw.price, 60);
    items.push({ name, quantity, ...(price ? { price } : {}) });
  }
  const optional = (key: "shipping" | "delivery", max: number) => {
    const found = text(value[key], max);
    return found ? { [key]: found } : {};
  };
  const payment = text(value.payment_method ?? value.paymentMethod, 80);
  const address = text(value.address, 300);
  const url = text(value.url, 2_000);
  const kind = value.kind === "booking" || value.kind === "subscription" || value.kind === "payment" || value.kind === "order" ? value.kind : undefined;
  return {
    ok: true,
    value: {
      merchant, items, total,
      ...optional("shipping", 60),
      ...(payment ? { paymentMethod: maskPaymentMethod(payment) } : {}),
      ...(address ? { address } : {}),
      ...optional("delivery", 120),
      ...(url && /^https?:\/\//iu.test(url) ? { url } : {}),
      ...(kind ? { kind } : {}),
    },
  };
}

/** Words in an app tool's action that buy, book, subscribe or move money. */
const MONEY_WORDS = new Set([
  "PURCHASE", "BUY", "CHECKOUT", "ORDER", "ORDERS", "PAY", "PAYMENT", "PAYMENTS", "CHARGE", "PAYOUT", "TRANSFER",
  "BOOK", "BOOKING", "RESERVE", "RESERVATION", "SUBSCRIBE", "SUBSCRIPTION", "DONATE", "INVOICE_PAY", "CAPTURE",
]);
const MONEY_READS = new Set(["GET", "LIST", "FETCH", "SEARCH", "READ", "FIND", "RETRIEVE", "LOOKUP", "VIEW", "CHECK", "COUNT", "CANCEL", "REFUND", "UPDATE", "DELETE", "DRAFT"]);
const CREATES = new Set(["CREATE", "PLACE", "SUBMIT", "CONFIRM", "COMPLETE", "EXECUTE", "SEND", "MAKE", "NEW", "ADD", "START", "INITIATE", "PROCESS", "BUY", "PURCHASE", "PAY", "CHECKOUT", "BOOK", "RESERVE", "SUBSCRIBE", "CHARGE", "TRANSFER", "CAPTURE", "DONATE", "PAYOUT"]);

const CHECK_OUT = /(?<![A-Z0-9])CHECK[^A-Z0-9]+OUT(?![A-Z0-9]|[^A-Z0-9]+OF(?![A-Z0-9]))/gu;

export const toolNameWords = (name: string): string[] =>
  name.replace(/([a-z0-9])([A-Z])/gu, "$1_$2").toUpperCase().replace(CHECK_OUT, "CHECKOUT").split(/[^A-Z0-9]+/u).filter(Boolean);

const APP_PREFIXED_NAME = /^[A-Z][A-Z0-9]*_[A-Z0-9_]+$/u;
const BARE_CHECK_OUT = /^CHECK_OUT(?:_|$)/u;
export const withoutAppPrefix = (name: string): string =>
  APP_PREFIXED_NAME.test(name) && !BARE_CHECK_OUT.test(name) ? name.slice(name.indexOf("_") + 1) : name;

/** Does this app tool buy, book, subscribe or send money? Reads, refunds and cancellations do not. */
export function isPurchaseTool(slug: string): boolean {
  const tokens = toolNameWords(withoutAppPrefix(slug));
  if (!tokens.length || MONEY_READS.has(tokens[0]!)) return false;
  return tokens.some((token) => MONEY_WORDS.has(token)) && tokens.some((token) => CREATES.has(token));
}

const BUYS_ANYWHERE = new RegExp(`${wholeWords(
  "place (?:your |my |an )?order|buy now|buy it now|buy|complete (?:order|purchase|checkout|payment|booking)|confirm (?:and pay|order|purchase|payment|booking)|submit (?:order|payment)|order now|checkout now|book now|reserve now|send money|send payment|purchase",
  "comprar(?: ahora)?|realizar (?:el )?pedido|finalizar (?:la )?(?:compra|pedido)|confirmar (?:la |el )?(?:compra|pedido|pago)|jetzt kaufen|kaufen|zahlungspflichtig bestellen|passer (?:la |ma )?commande|acheter|acheter maintenant",
  "acquista(?: ora)?|compra(?: ora)?|ordina ora|conferma (?:l['’])?ordine|effettua (?:l['’])?ordine|comprar agora|finalizar (?:a )?compra|finalizar pedido|fazer pedido|confirmar pedido|kup(?: teraz)?|kupuję|zamawiam|złóż zamówienie|zamawiam i płacę|satın al|hemen al|sipariş ver|siparişi (?:tamamla|onayla)",
  "đặt hàng|mua ngay|mua|đặt mua|купить(?: сейчас)?|оформить заказ|подтвердить заказ|заказать|купити(?: зараз)?|оформити замовлення|підтвердити замовлення|замовити",
)}|注文を確定|注文する|購入(?!履歴)|下单|下單|(?:购买|購買)(?![记記紀][录錄])|提交订单|提交訂單|送出訂單|주문하기|구매(?! ?내역)|ऑर्डर करें|खरीदें`, "iu");

const BUYS_AT_A_CHECKOUT = new RegExp(`${wholeWords(
  "pay(?: now| securely| with)?|subscribe(?: now)?|start (?:my |your )?(?:subscription|membership|free trial|trial)|try (?:it )?(?:for )?free|upgrade(?: now| to [\\p{L}\\p{N}+ ]+)?|donate",
  "pagar|suscribirse|bezahlen|bestellen|abonnieren|commander|payer|s['’]abonner|paga|ordina(?! per)|abbonati|assinar|zapłać|zamów|subskrybuj|öde|ödeme yap|abone ol|thanh toán|оплатить|подписаться|сплатити|оплатити|підписатися",
)}|^order[^\\p{L}]*$|支払(?!い?方法)|(?:支付|付款)(?!方式)|結帳|结账|结算|订阅|訂閱|결제(?! ?(?:수단|내역))|^주문$|구독|भुगतान करें`, "iu");

/** Words a button carries that only look like the last step: adding to a cart, going to checkout, saving a card. */
const NOT_YET = /\b(?:add to (?:cart|bag|basket)|go to (?:cart|checkout)|proceed to checkout|continue shopping|order by|sort order|view (?:cart|order)|continue to (?:shipping|payment)|save (?:card|address)|apply|purchase (?:history|details|protection)|order (?:history|details|status|summary|number)|buy (?:it )?again|subscribe to (?:our |the )?newsletter|pay (?:bills|in \d+(?: payments)?|later))\b/giu;

/** A page that is the last steps of a purchase, by its address or title. */
export const CHECKOUT_PAGE = /(?:checkout|\/buy\/|\/payment|\/pay\b|\/order[-_/]?review|place[-_]?order|\/purchase|\/billing|\/subscribe|\/booking|\/reserve|\/cart\/confirm|spc\b|gp\/buy)/iu;

const PAYS_AMOUNT = /\b(?:pay(?: now| securely)?|pagar|payer) +(?:[a-z]{0,3} ?[$€£₹¥] ?\d|(?:usd|eur|gbp|inr|jpy) ?\d|\d[\d.,]* ?(?:[$€£₹¥]|(?:usd|eur|gbp|inr|jpy)\b))|\d ?(?:€|eur) bezahlen\b/iu;

const withoutLookalikes = (controlName: string): string => cleanedName(controlName).replace(NOT_YET, " ");

export function namesPurchase(controlName: string): boolean {
  const name = withoutLookalikes(controlName);
  return BUYS_ANYWHERE.test(name) || BUYS_AT_A_CHECKOUT.test(name);
}

/** Is clicking a control with this name a purchase's final step? `page` is the page's address and title. */
export function finishesPurchase(controlName: string, page: string): boolean {
  const name = withoutLookalikes(controlName);
  return PAYS_AMOUNT.test(name) || BUYS_ANYWHERE.test(name) || BUYS_AT_A_CHECKOUT.test(name) && CHECKOUT_PAGE.test(page);
}

export function linkFinishesPurchase(linkName: string, page: string): boolean {
  if (!finishesPurchase(linkName, page)) return false;
  const rest = [PAYS_AMOUNT, BUYS_ANYWHERE, BUYS_AT_A_CHECKOUT].reduce((left, one) => left.replace(one, " "), withoutLookalikes(linkName));
  return CHECKOUT_PAGE.test(page) || !/\p{L}/u.test(rest);
}
