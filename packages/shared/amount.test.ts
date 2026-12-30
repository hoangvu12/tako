import { expect, it } from "vite-plus/test";

import { showsAnotherTotal, showsTotal } from "./amount.ts";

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

it.each([
  ["Steel kettle $45.00 | Total with shipping $61.00", "$45.00", true], ["Steel kettle $45.00 | Total | $61.00", "$45.00", true], ["Kettle $45.00 | Total | USD | $61.00", "$45.00", true], ["Kettle $45.00 | Total | USD $61.00", "$45.00", true],
  ["Total 61.00", "$45.00", true], ["Gesamtsumme 61,00 €", "45.00 EUR", true], ["Tổng cộng | 450.000₫", "350.000₫", true], ["合計 ¥6,100", "¥4,500", true], ["Total $45.00", "Free", true],
  ["Bag total $45.00 | Shipping $16.00 | Order total $61.00", "$45.00", true], ["商品合計 ¥4,500 | 送料 ¥1,600 | 合計 ¥6,100", "¥4,500", true], ["Tổng tiền hàng ₫350.000 | Phí ₫50.000 | Tổng thanh toán ₫400.000", "₫350.000", true],
  ["Kettle $45.00 | Total | Including $5.00 in taxes | USD | $61.00", "$45.00", true], ["Kettle €45.00 | Total | (incl. VAT) | €61.00", "€45.00", true], ["Gesamt | 2 | 450,00 €", "€45.00", true],
  ["Total tax included $61.00", "$45.00", true], ["Total balance due $61.00", "$45.00", true], ["Tổng cộng 610.000 VNĐ", "450.000₫", true],
  ["Total $45.00 | Recurring total $40.00 / month", "$45.00", false], ["Total $0.00 | Recurring total $9.99 / month", "Free", false], ["Tổng thanh toán 450.000₫ | Tổng tiết kiệm 50.000₫", "450.000₫", false], ["Total $45.00 | Total with Express $61.00", "$45.00", false],
  ["Due now $10.00 | Total due at property $50.00", "$10.00", false], ["Due today $0.00 | Total after trial $9.99", "Free", false], ["Thanh toán 450.000₫ | Tổng giảm giá 50.000₫", "450.000₫", false], ["Pay $45.00 | Shipping total $5.00", "$45.00", false],
  ["You pay $45.00 | You save a total of $5.00", "$45.00", false], ["You pay $45.00 | Total GST $4.09", "$45.00", false], ["Total $45.00 | Total due at property $50.00", "$45.00", false],
  ["Subtotal $40.00 | Total $45.00", "$45.00", false], ["Total | $45.00", "45 USD", false], ["Total | Including $5.00 in taxes | USD | $45.00", "$45.00", false], ["Gesamt | 2 | 450,00 €", "€450.00", false], ["Total due today $0.00", "Free", false],
  ["Total $50.00 | Gift card -$5.00 | You pay $45.00", "$45.00", false], ["Summe 50,00 € | Gutschein -5,00 € | Zu zahlen 45,00 €", "€45.00", false], ["Tổng tiền 500.000₫ | Giảm giá 50.000₫ | Cần thanh toán 450.000₫", "450.000₫", false],
  ["Total raised | $12,430.00 | Your donation $25.00", "$25.00", false], ["You send $45.00 | Total balance $1,204.50", "$45.00", false], ["To pay $45.00 | Total VAT $5.00", "$45.00", false],
  ["Subtotal $40.00", "$45.00", false], ["Steel kettle $40.00", "$45.00", false], ["Total items: 3", "$45.00", false], ["Total savings $5.00", "$45.00", false], ["Total | Pay by 30 December", "$45.00", false], ["", "$45.00", false],
])("the page %j shows another total than %j: %s", (page, total, isAnother) => {
  expect(showsAnotherTotal(page, total)).toBe(isAnother);
});
