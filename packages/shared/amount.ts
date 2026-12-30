import { wholeWords } from "./words-in-names.ts";

const CURRENCIES: ReadonlyArray<readonly [name: string, words: string]> = [
  ["EUR", "€|eur|euros?"], ["GBP", "£|gbp"], ["INR", "₹|inr|rs\\.?"], ["VND", "₫|đ|vnd|vnđ"], ["KRW", "₩|krw"], ["¥", "¥|円|元|jpy|cny|rmb"], ["PLN", "zł|pln"], ["CHF", "chf"], ["TRY", "₺|try|tl"], ["UAH", "₴|uah|грн\\.?"], ["RUB", "₽|rub|руб\\.?"],
  ["BRL", "r\\$|brl"], ["$", "(?:us|ca|au|nz|hk|sg?|mx)?\\$|usd|cad|aud|nzd|hkd|sgd|mxn|dollars?"],
];
const CURRENCY = CURRENCIES.map(([, words]) => words).join("|");
const NUMBER = "\\d{1,3}(?:[ \\u00a0\\u202f'’]\\d{3})+(?:[.,]\\d{1,2})?|\\d+(?:[.,]\\d+)*";
const AMOUNT = new RegExp(`(?<![\\d.,])(?:(?<![\\p{L}\\p{N}])(?<before>${CURRENCY})[ \\u00a0\\u202f]*)?(?<number>${NUMBER})(?![\\d])(?:[ \\u00a0\\u202f]*(?<after>${CURRENCY})(?![\\p{L}\\p{N}]))?`, "giu");

interface Amount { cents: number; currency?: string; isPlainNumber: boolean; isPrice: boolean }

function centsOf(number: string): number {
  const [, whole = number, part = ""] = /^(.*)[.,](\d{1,2})$/u.exec(number) ?? [];
  return Number(whole.replace(/\D/gu, "")) * 100 + Number(part.padEnd(2, "0"));
}

const currencyOf = (word: string): string | undefined => CURRENCIES.find(([, words]) => new RegExp(`^(?:${words})$`, "iu").test(word))?.[0];

function amountsIn(text: string): Amount[] {
  return [...text.matchAll(AMOUNT)].map(({ groups }) => {
    const word = groups!.before ?? groups!.after, currency = word && currencyOf(word);
    return { cents: centsOf(groups!.number!), isPlainNumber: !word && /^\d+$/u.test(groups!.number!), isPrice: Boolean(word) || /[.,]\d{2}$/u.test(groups!.number!), ...(currency ? { currency } : {}) };
  });
}

function amountsNamed(total: string): Amount[] {
  const named = amountsIn(total), priced = named.filter(({ currency }) => currency);
  return priced.length ? priced : named;
}

const isSameSum = (one: Amount, other: Amount): boolean => one.cents === other.cents && (!one.currency || !other.currency || one.currency === other.currency);

export function showsTotal(page: string, total: string): boolean {
  const [wanted, ...more] = amountsNamed(total);
  return wanted !== undefined && !more.length && amountsIn(page).some((shown) => !shown.isPlainNumber && isSameSum(shown, wanted));
}

export const BETWEEN_LINES = " | ";
const TOTAL = new RegExp(`${wholeWords(
  "total|totale|totaal|totalt|amount due|amount to pay|gesamt|gesamtsumme|gesamtbetrag|summe|endbetrag|importe|montant à payer|razem|suma|do zapłaty|toplam",
  "tổng|tổng cộng|tổng tiền|thành tiền|итого|всего|к оплате|разом|усього|до сплати",
)}|合計|合计|总计|總計|합계|कुल`, "iu");
const NOT_WHAT_IS_PAID = new RegExp([
  String.raw`(?:sub|sous|ara|items?|products?|goods|merchandise|bag|basket|cart|shipping|delivery|tax|recurring|renewal)[\s-]*to(?:tal|plam)`, String.raw`商品(?:合計|合计|总计|總計)|tổng (?:tiền hàng|tiết kiệm|giảm giá)|sav(?:e|ed|ings?)(?![\p{L}])`,
  String.raw`total (?:fees|due at|after (?:the |your )?(?:free )?trial|discounts?|before|vat|gst|tax(?:es)?(?! incl)|shipping|items|weight|points|raised|balance(?! due))`,
].join("|"), "iu");
const LINES_BELOW_ITS_NAME = 3;

const isPriceAlone = (line: string): boolean => {
  const before = line.slice(0, Math.max(0, line.search(AMOUNT))).trim();
  return (!before || currencyOf(before) !== undefined) && amountsIn(line).some(({ isPrice }) => isPrice);
};

export function showsAnotherTotal(page: string, total: string): boolean {
  const lines = page.split(BETWEEN_LINES);
  const first = lines.findIndex((line, index) => TOTAL.test(line) && !NOT_WHAT_IS_PAID.test(line)
    && (amountsIn(line).some(({ isPrice }) => isPrice) || lines.slice(index + 1, index + 1 + LINES_BELOW_ITS_NAME).some(isPriceAlone)));
  const fromThere = lines.slice(first).flatMap(amountsIn), wanted = amountsNamed(/\d/u.test(total) ? total : "0");
  return first >= 0 && !fromThere.some((shown) => !shown.isPlainNumber && wanted.some((one) => isSameSum(shown, one)));
}
