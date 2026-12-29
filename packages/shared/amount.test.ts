import { expect, it } from "vite-plus/test";

import { showsTotal } from "./amount.ts";

it.each([
  ["Total 1.299,00 €", "$1,299.00", false], ["Total 1.299,00 €", "1299 EUR", true], ["Order total: $1,299.00", "1299 USD", true], ["Pay US$1,299", "$1,299.00", true],
  ["Summe 1 299,00 €", "1299.00 EUR", true], ["CHF 1’299.50", "1299.50 CHF", true], ["Total with shipping 29.40 EUR", "€29.40", true], ["Gesamt: 29,40 €", "29.4 EUR", true],
  ["Total 129.40 EUR", "29.40 EUR", false], ["Total 29.40 EUR", "29.00 EUR", false], ["Total 34.30 EUR, items 24.40 EUR", "29.40 EUR", false], ["Tổng 350.000₫", "350000 VND", true],
  ["¥12,800", "12800 JPY", true], ["Total 29.40", "29.40 EUR", true], ["Total 29.40 EUR", "free", false], ["Total 29.40 EUR", "2 for 14.70 EUR, 29.40 EUR", false],
  ["Total 35.00 EUR | 30 days to return it", "30.00 EUR", false], ["Total 34.00 EUR | Arrives 29 December", "29.00 EUR", false], ["Total | $29.40", "29.40 EUR", false], ["Total | Rs.1,299", "1299 INR", true],
  ["Total 29.40 EUR", "29.40 EUR (2 items)", true], ["R$ 1.299,90", "1299.90 BRL", true], ["", "29.40 EUR", false],
])("on the page %j the total %j is there: %s", (page, total, isThere) => {
  expect(showsTotal(page, total)).toBe(isThere);
});
