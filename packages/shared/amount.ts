const CURRENCIES: ReadonlyArray<readonly [name: string, words: string]> = [
  ["EUR", "€|eur|euros?"], ["GBP", "£|gbp"], ["INR", "₹|inr|rs\\.?"], ["VND", "₫|đ|vnd"], ["KRW", "₩|krw"], ["¥", "¥|円|元|jpy|cny|rmb"], ["PLN", "zł|pln"], ["CHF", "chf"], ["TRY", "₺|try|tl"], ["UAH", "₴|uah|грн\\.?"], ["RUB", "₽|rub|руб\\.?"],
  ["BRL", "r\\$|brl"], ["$", "(?:us|ca|au|nz|hk|sg?|mx)?\\$|usd|cad|aud|nzd|hkd|sgd|mxn|dollars?"],
];
const CURRENCY = CURRENCIES.map(([, words]) => words).join("|");
const NUMBER = "\\d{1,3}(?:[ \\u00a0\\u202f'’]\\d{3})+(?:[.,]\\d{1,2})?|\\d+(?:[.,]\\d+)*";
const AMOUNT = new RegExp(`(?<![\\d.,])(?:(?<![\\p{L}\\p{N}])(?<before>${CURRENCY})[ \\u00a0\\u202f]*)?(?<number>${NUMBER})(?![\\d])(?:[ \\u00a0\\u202f]*(?<after>${CURRENCY})(?![\\p{L}\\p{N}]))?`, "giu");

interface Amount { cents: number; currency?: string; isPlainNumber: boolean }

function centsOf(number: string): number {
  const [, whole = number, part = ""] = /^(.*)[.,](\d{1,2})$/u.exec(number) ?? [];
  return Number(whole.replace(/\D/gu, "")) * 100 + Number(part.padEnd(2, "0"));
}

const currencyOf = (word: string): string | undefined => CURRENCIES.find(([, words]) => new RegExp(`^(?:${words})$`, "iu").test(word))?.[0];

function amountsIn(text: string): Amount[] {
  return [...text.matchAll(AMOUNT)].map(({ groups }) => {
    const word = groups!.before ?? groups!.after, currency = word && currencyOf(word);
    return { cents: centsOf(groups!.number!), isPlainNumber: !word && /^\d+$/u.test(groups!.number!), ...(currency ? { currency } : {}) };
  });
}

export function showsTotal(page: string, total: string): boolean {
  const named = amountsIn(total), priced = named.filter(({ currency }) => currency), [wanted, ...more] = priced.length ? priced : named;
  return wanted !== undefined && !more.length && amountsIn(page).some(({ cents, currency, isPlainNumber }) => !isPlainNumber && cents === wanted.cents && (!currency || !wanted.currency || currency === wanted.currency));
}
