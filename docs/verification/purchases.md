# Purchases and email review

A purchase (an order, a booking, a subscription, a payment, money sent) needs a
confirmed `confirm_purchase` summary in that conversation, whether the bot buys
through a connected app, its browser or a computer: buying is refused until then,
and one confirmation lets one buying step through. At Supervised the summary waits
on a **Confirm purchase** card. On Auto the second AI judges it with what the
person asked and their rules: allowed, it is confirmed with one line in the chat
and no card; otherwise, or when it gives no clear answer, the card waits, with
**Always allow** where it proposes a rule. An Ask first rule always shows the card. At Full access nothing asks: the
browser and the computer press Pay, an app call that buys runs, and
`confirm_purchase` confirms at once with no card. A Read-only bot is refused in
words. In Auto and Supervised an email a bot sends through Gmail, Outlook or a
mailbox connected by address and password shows as a **Send this email?** card
with its recipients, subject and whole text, which the person can edit before
**Send email**; on Auto the second AI may let it through when a Never ask rule
covers it or the person gave the exact words and who gets them. At Full access
it goes out.

## Run

```sh
TAKO_VITEST_WORKERS=2 pnpm exec vp test run packages/shared/purchase.test.ts packages/shared/commit-words.test.ts apps/server/purchase-gate.test.ts apps/server/browser/step-kind.test.ts apps/server/browser/reading-script.test.ts apps/server/computers/step-kind.test.ts apps/server/host/browser-call.test.ts apps/server/app-door/door.test.ts apps/server/routes/purchases.test.ts apps/server/outbound-hold.test.ts apps/server/email/host.test.ts apps/web/src/components/organisms/message-cards/ReviewCards.dom.test.ts
```

`TAKO_UI_E2E=1 pnpm exec vp test run scripts/testing/browser-shop-ui.e2e.test.ts` runs the
shop in a real browser; `TAKO_UI_E2E=1` installs the pinned one when none is there.

## What it checks

- `packages/shared/purchase.test.ts`: which app tools buy (create an order, a payment, a
  booking, a subscription, a transfer) and which do not (reads, refunds,
  cancellations, updates); which button names on which pages are a purchase's
  last step, in every language Tako ships, and which only look like one (Add to cart,
  Proceed to checkout, Purchase history, Subscribe outside a checkout); the
  summary masks a full card number; the email review reads Gmail and Outlook
  sends and writes the person's edits where each app reads them.
- `packages/shared/commit-words.test.ts`: the button names that send, delete, share,
  book or save in every language Tako ships, the ones that only open or sort, and
  that a name in a script or language the words do not cover counts as committing.
- `apps/server/browser/reading-script.test.ts`: which page scripts only read.
- `apps/server/browser/step-kind.test.ts`: Place order, Buy now, Pay and the like
  (by ref, selector, text or point), and Enter or a submitting fill on a
  checkout page, are sorted as buying, also inside a batch; other named buttons
  that send or change something, and buttons without a name, as committing;
  looking, scrolling and filling in as neither.
- `apps/server/purchase-gate.test.ts`: a confirmation lets exactly one buying step
  through, is given back when that step fails, lasts ten minutes and stays with
  its own browser session or, for a computer, its own conversation.
- `apps/server/host/browser-call.test.ts`: a step that only looks asks nothing, a
  committing one is asked about once, and a refused one never reaches the page;
  two purchases in one call are refused, and a press that breaks off uses the yes up.
- `scripts/testing/browser-shop-ui.e2e.test.ts`: the real server and browser with a
  stand-in bot and second AI, from a search in a small shop to its payment: allowed,
  one order, one line and no card; stopped, a card whose Always allow lets the next
  order go under the saved rule; and a page of menus, links, sorting and a
  cookie notice with no check at all. A button named by a part of its words
  (`text=$45.00` for **Pay $45.00**) counts by all of them, a renamed one by its new
  name, and a line break typed into a field for one line goes in as a space.
- `apps/server/routes/purchases.test.ts`: `confirm_purchase` grants the browser its
  one step only after a yes from the person or, on Auto, the second AI; Cancel leaves the browser refusing;
  a call that asks to buy without asking still waits; at Full access it confirms
  with no card, at Supervised it waits on the card, and a Read-only bot is
  refused in words.
- `apps/server/outbound-hold.test.ts`: an app tool that buys is refused, with no card,
  until an order summary was confirmed in that conversation, also when
  the second AI would allow the call itself, and runs at once at Full access; one confirmation
  lets exactly one such call through within ten minutes, a
  cancelled one none; an email from the person's own mailbox waits on the same
  review card in Auto and Supervised, named by its address, and goes out as edited;
  at Full access an email and a 26th send in a row go out with no card.
- `apps/web/src/components/organisms/message-cards/ReviewCards.dom.test.ts`: the cards as the composer and the
  transcript draw them, on desktop and phone alike (the phone renders the same
  chat): the whole order with Cancel and Confirm purchase, and Always allow only
  when the card brings a rule;
  the email with Edit and Send email carrying the edits; the record once
  answered.
- `apps/server/computers/step-kind.test.ts`: on a computer, the window titles and
  element names the bot last read sort a click on Place order or Buy now, and a
  click by point or Enter on a checkout or payment screen, as buying; a named
  Send or Delete, or an element without a name, as committing. A confirmed
  purchase lets one press on a named Pay button through; any other press at the
  checkout is checked.
- `apps/server/email/host.test.ts`: a send from a mailbox connected by address and
  password reaches the mail server only after the review answers, with the
  person's edits; a declined one never does.
- `apps/server/app-door/door.test.ts`: a Gmail draft sent by id is read first, so
  its card shows the recipients, subject and text that go out.
- A purchase card is reviewed on screen: a spoken yes on a voice call and a 👍
  reaction never confirm one (`packages/shared/purchase.test.ts`).

## In the real renderer

Start `apps/server/testing/fake-apps.ts` from a small script, then launch at Supervised with
`TAKO_APP_CATALOG_DIR` set to its `catalogDir` and `FAKE_CLAUDE_MCP_TOOLS_FILE` pointing at a JSON
list the fake engine calls each turn (`node --experimental-strip-types
scripts/control-tako.ts ui launch --tool-calls '[]'`). Rewrite the file before
each `send`:

1. An action that buys (add one, such as a shop's `create_order`, to the fake's list) through `apps` `run_app_action`, then
   `confirm_purchase` with a summary, then the same order again. The first order
   is refused with no card; the card shows the order; after **Confirm purchase**
   exactly one order reaches the fake service.
2. `gmail_send_email`: **Edit**, change the text, **Send email**: the fake
   service gets the edited body. Again with **Don't send**: nothing reaches it.

Last exercised 2026-12-03 at 1440 and 390 wide; screenshots in the owner's review
folder.

## Limits

No real shop, checkout page, mail server, Gmail or Outlook send is exercised: the apps, the
browser and the computer drivers are stand-ins. A click by point in the bot's
browser is named by the element the page has there; a point inside a payment
frame cannot be named and counts as the last step on a checkout page. On a
computer, labels and page context come from the driver's last answers, read in
the shapes its tree and window lines are expected to take; a click by point is
gated only when the last screen the bot read was a checkout or showed a purchase
button.
