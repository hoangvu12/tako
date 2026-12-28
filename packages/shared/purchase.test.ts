import { describe, expect, it } from "vite-plus/test";

import { editedEmailArguments, mailOf, normalizeEmailEdits } from "./email-review.ts";
import { liveCardKind, liveDecisionRefusal } from "./live-approval.ts";
import { isOutboundTool } from "./outbound.ts";
import { finishesPurchase, isPurchaseTool, linkFinishesPurchase, maskPaymentMethod, parsePurchaseSummary } from "./purchase.ts";

describe("app tools that buy", () => {
  it.each([
    "SHOPIFY_CREATE_ORDER", "STRIPE_CREATE_PAYMENT_INTENT", "PAYPAL_CREATE_PAYMENT", "AMAZON_PLACE_ORDER", "CALENDLY_BOOK_MEETING_SLOT",
    "STRIPE_CREATE_SUBSCRIPTION", "WISE_CREATE_TRANSFER", "SQUARE_CREATE_PAYMENT", "SHOPIFY_CHECK_OUT", "CHECK_OUT", "CHECK_OUT_CART", "mcp__shop__check_out", "mcp__shop__checkOutCart",
  ])("%s waits on Confirm purchase and counts as outbound", (slug) => {
    expect(isPurchaseTool(slug)).toBe(true);
    expect(isOutboundTool(slug)).toBe(true);
  });

  it.each(["SHOPIFY_GET_ORDER", "SHOPIFY_LIST_ORDERS", "STRIPE_REFUND_PAYMENT", "SHOPIFY_UPDATE_ORDER", "STRIPE_CANCEL_SUBSCRIPTION", "GMAIL_SEND_EMAIL", "TODOIST_REORDER_TASKS", "SHOPIFY_CHECK_OUT_OF_STOCK", "SHOPIFY_CHECK_ORDER"])("%s does not", (slug) => {
    expect(isPurchaseTool(slug)).toBe(false);
  });
});

describe("a purchase's last step on a page", () => {
  it.each([
    ["Place your order", "https://www.amazon.com/gp/buy/spc/handlers/display.html"],
    ["Buy now", "https://shop.example/product/1"],
    ["Pay $45.00", "https://shop.example/checkout/payment"],
    ["Complete purchase", "https://shop.example/cart"],
    ["Book now", "https://hotel.example/rooms"],
    ["Subscribe", "https://news.example/subscribe/checkout"],
    ["Realizar pedido", "https://tienda.example/checkout"],
    ["Jetzt kaufen", "https://laden.example/kasse"],
    ["注文を確定する", "https://shop.example.jp/checkout"],
    ["Save card and pay $45", "https://shop.example/checkout"],
    ["Apply and place order", "https://shop.example/checkout"],
    ["Save card and pay $45", "https://shop.example/wallet"],
    ["Pay now US$45.00", "https://shop.example/step-3"],
    ["Pay 45,00 €", "https://shop.example/step-3"],
    ["Jetzt 45 € bezahlen", "https://laden.example/kasse"],
    ["Đặt hàng", "https://shop.example/cart"],
    ["Thanh toán", "https://shop.example/checkout"],
    ["Оплатить", "https://shop.example/checkout"],
    ["Order", "https://shop.example/checkout"],
    ["Upgrade to Pro", "https://app.example/billing"],
    ["Start free trial", "https://app.example/checkout"],
    ["결제하기", "https://shop.example/checkout"],
    ["提交订单", "https://shop.example/cart"],
    ["Complete your order", "https://shop.example/bag"],
    ["Finalize order", "https://shop.example/checkout"],
    ["Jetzt bezahlen", "https://laden.example/warenkorb"],
    ["Bestellung abschließen", "https://laden.example/kasse"],
  ])("%s on %s", (name, page) => {
    expect(finishesPurchase(name, page)).toBe(true);
  });

  it.each([
    ["Add to cart", "https://shop.example/product/1"],
    ["Proceed to checkout", "https://shop.example/cart"],
    ["Continue to payment", "https://shop.example/checkout/shipping"],
    ["Subscribe", "https://youtube.example/channel"],
    ["Pay bills", "https://bank.example/home"],
    ["Pay in 4 payments of $11.25", "https://shop.example/product/1"],
    ["Purchase history", "https://shop.example/account"],
    ["Payment methods", "https://shop.example/checkout"],
    ["Search", "https://shop.example/checkout"],
    ["Edit order", "https://shop.example/checkout"],
    ["Order", "https://shop.example/menu"],
    ["付款方式", "https://shop.example/checkout"],
  ])("not %s on %s", (name, page) => {
    expect(finishesPurchase(name, page)).toBe(false);
  });
});

it("takes a link that buys as the last step by its whole name, or at a checkout", () => {
  expect(["Buy now", "Pay $45.00"].filter((name) => !linkFinishesPurchase(name, "https://shop.example/product/1"))).toEqual([]);
  expect(linkFinishesPurchase("How to send money abroad", "https://bank.example/help")).toBe(false);
  expect(linkFinishesPurchase("Continue and pay now", "https://shop.example/checkout")).toBe(true);
});

describe("the order summary", () => {
  it("keeps what the card shows and masks a full card number", () => {
    const parsed = parsePurchaseSummary({
      merchant: "Acme", items: [{ name: "Kettle", quantity: 2, price: "$20.00" }], total: "$45.00", shipping: "$5.00",
      payment_method: "Visa 4111 1111 1111 4242", address: "1 Main St", delivery: "Fri, Nov 21", url: "javascript:alert(1)",
    });
    expect(parsed).toEqual({ ok: true, value: {
      merchant: "Acme", items: [{ name: "Kettle", quantity: 2, price: "$20.00" }], total: "$45.00", shipping: "$5.00",
      paymentMethod: "Visa •••• 4242", address: "1 Main St", delivery: "Fri, Nov 21",
    } });
    expect(maskPaymentMethod("Mastercard ending 5555")).toBe("Mastercard ending 5555");
  });

  it("refuses a summary without what the person needs to decide", () => {
    expect(parsePurchaseSummary({ merchant: "Acme", items: [{ name: "Kettle", quantity: 1 }] })).toMatchObject({ ok: false, error: expect.stringMatching(/total/) });
    expect(parsePurchaseSummary({ merchant: "Acme", items: [], total: "$1" })).toMatchObject({ ok: false, error: expect.stringMatching(/items/) });
    expect(parsePurchaseSummary({ merchant: "Acme", items: [{ name: "Kettle", quantity: 0 }], total: "$1" })).toMatchObject({ ok: false });
  });
});

describe("the email review", () => {
  const full = { to: ["a@x.com"], subject: "Hi", text: "Hello" };
  const review = (args: unknown) => mailOf({ slug: "EMAIL_SEND_MESSAGE", arguments: args })?.review;

  it("shows everyone and everything an email from the person's own mailbox goes out with", () => {
    expect(review({ ...full, to: ["a@x.com", "b@x.com"], cc: ["c@x.com"], bcc: ["d@x.com"], attachments: ["/work/plan.pdf"], account: "me@x.com", mailbox: "INBOX", reply_to_uid: 4 }))
      .toEqual({ app: "Email", to: ["a@x.com", "b@x.com"], cc: ["c@x.com"], bcc: ["d@x.com"], subject: "Hi", body: "Hello", files: [{ name: "plan.pdf" }] });
    expect(review({ bcc: ["d@x.com"], subject: "Hi", text: "Hello" }), "only a Bcc").toMatchObject({ to: [], bcc: ["d@x.com"] });
  });

  it("knows an email it can't show whole for an email, and tells other calls apart", () => {
    for (const args of [{ ...full, text: "" }, { ...full, to: [] }, { ...full, reply_to: "b@x.com" }, { ...full, cc: { address: "b@x.com" } }, { ...full, attachments: [{ id: "k" }] }]) {
      expect(review(args), JSON.stringify(args)).toBeNull();
    }
    for (const slug of ["EMAIL_READ_MESSAGE", "slack/slack_post_message"]) expect(mailOf({ slug, arguments: full }), slug).toBeNull();
  });

  it("writes edits where the mailbox reads them, and refuses an address that is not one", () => {
    expect(normalizeEmailEdits({ to: "a@x.com; nope" })).toBeNull();
    expect(normalizeEmailEdits({ body: "  " })).toBeNull();
    const call = { slug: "EMAIL_SEND_MESSAGE", arguments: { ...full, cc: ["c@x.com"], reply_to_uid: 4 } };
    expect(editedEmailArguments(call, { to: ["b@x.com", "e@x.com"], cc: [], body: "Hey" })).toEqual({ to: ["b@x.com", "e@x.com"], cc: [], subject: "Hi", text: "Hey", reply_to_uid: 4 });
    expect(editedEmailArguments(call, { subject: "Later" })).toEqual({ ...call.arguments, subject: "Later" });
  });
});

describe("a long order", () => {
  it("is never shown for approval with items missing", () => {
    const items = Array.from({ length: 31 }, (_, i) => ({ name: `Part ${i}`, quantity: 1 }));
    expect(parsePurchaseSummary({ merchant: "Acme", total: "$90.00", items })).toEqual({ ok: false, error: expect.stringContaining("at most 30") });
    expect(parsePurchaseSummary({ merchant: "Acme", total: "$90.00", items: items.slice(1) })).toMatchObject({ ok: true, value: { items: items.slice(1) } });
  });
});

describe("a voice call never confirms a purchase", () => {
  it("reads every purchase card as one to review on screen", () => {
    const card = { title: "Confirm purchase", subtitle: "", options: [], requestId: "r1", tool: "confirm_purchase" };
    expect(liveCardKind({ ...card, purchase: { merchant: "Acme", items: [{ name: "Kettle", quantity: 1 }], total: "$1" } })).toBe("review");
    expect(liveCardKind({ ...card, tool: "SHOPIFY_CREATE_ORDER", outboundRequest: { tool: "SHOPIFY_CREATE_ORDER", app: "Shopify", purchase: true } })).toBe("review");
    expect(liveDecisionRefusal({ ...card, tool: "STRIPE_CREATE_PAYMENT_INTENT" })).toMatch(/on screen/);
    expect(liveCardKind({ ...card, tool: "GMAIL_SEND_EMAIL" })).toBe("approval");
  });
});
