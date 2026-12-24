import { describe, expect, it } from "vite-plus/test";

import { COMPUTER_PURCHASE_REFUSAL, createComputerPurchases } from "./computer-purchase.ts";
import { PurchaseGate } from "./purchase-gate.ts";

const answer = (data: object) => ({ content: [{ type: "text", text: JSON.stringify({ version: "2.7", ok: true, command: "snapshot", data }) }] });
const page = (title: string, address: string, buttons: Record<string, string>) => answer({
  snapshot_id: "s8f3k2p9",
  window: { id: "w-1", title, app_name: "chromium", is_focused: true },
  tree: {
    role: "window", name: title, children: [
      { ref_id: "@s8f3k2p9:e1", role: "textfield", name: "Address and search bar", value: address },
      { role: "document", name: title, children: Object.entries(buttons).map(([ref, name]) => ({ ref_id: `@s8f3k2p9:${ref}`, role: "button", name })) },
    ],
  },
});
const checkout = page("Checkout - Acme Home - Chromium", "shop.example.com/checkout/payment", { e7: "Apply", e9: "Place your order", e10: "Pay" });
const click = (ref: string) => ({ command: "click", ref_id: `@s8f3k2p9:${ref}` });

describe("a computer's screen and the last step of a purchase", () => {
  it("refuses a click on a button that finishes a purchase, not on another one", () => {
    const purchases = createComputerPurchases();
    purchases.seen("chat", checkout);
    expect(purchases.refusal("chat", click("e9"), false)).toBe(COMPUTER_PURCHASE_REFUSAL);
    expect(purchases.refusal("chat", click("e10"), false)).toBe(COMPUTER_PURCHASE_REFUSAL);
    expect(purchases.refusal("chat", click("e7"), false)).toBeNull();
    expect(purchases.refusal("chat", { command: "snapshot", app: "chromium" }, false)).toBeNull();
    expect(purchases.refusal("another chat", click("e9"), false)).toBeNull();
  });

  it("on a checkout page refuses what it can't name: a point, a ref nobody read, Enter and a typed line break", () => {
    const purchases = createComputerPurchases();
    purchases.seen("chat", checkout);
    expect(purchases.refusal("chat", { command: "mouse-click", xy: "640,520", headed: true }, false)).toBe(COMPUTER_PURCHASE_REFUSAL);
    expect(purchases.refusal("chat", click("e42"), false)).toBe(COMPUTER_PURCHASE_REFUSAL);
    expect(purchases.refusal("chat", { command: "press", combo: "ctrl+Return" }, false)).toBe(COMPUTER_PURCHASE_REFUSAL);
    expect(purchases.refusal("chat", { command: "type", ref_id: "@s8f3k2p9:e1", text: "yes\n" }, false)).toBe(COMPUTER_PURCHASE_REFUSAL);
    expect(purchases.refusal("chat", { command: "type", ref_id: "@s8f3k2p9:e1", text: "4242" }, false)).toBeNull();
    expect(purchases.refusal("chat", { command: "press", combo: "tab" }, false)).toBeNull();
  });

  it("knows a checkout by its address, and by a button that buys at once", () => {
    const address = createComputerPurchases();
    address.seen("chat", page("Acme Home - Chromium", "shop.example.com/checkout", { e2: "Next" }));
    expect(address.refusal("chat", { command: "press", combo: "enter" }, false)).toBe(COMPUTER_PURCHASE_REFUSAL);
    const button = createComputerPurchases();
    button.seen("chat", page("Kettle - Chromium", "shop.example.com/p/kettle", { e2: "Add to cart", e4: "Buy now" }));
    expect(button.refusal("chat", { command: "mouse-click", xy: "10,20" }, false)).toBe(COMPUTER_PURCHASE_REFUSAL);
    expect(button.refusal("chat", click("e2"), false)).toBeNull();
  });

  it("leaves other windows alone, also while a checkout is open behind them", () => {
    const purchases = createComputerPurchases();
    purchases.seen("chat", answer([
      { id: "w-1", title: "Inbox - Mail", app_name: "mail", is_focused: true },
      { id: "w-2", title: "Checkout - Acme Home", app_name: "chromium", is_focused: false },
    ]));
    expect(purchases.refusal("chat", { command: "mouse-click", xy: "10,20" }, false)).toBeNull();
    expect(purchases.refusal("chat", { command: "press", combo: "enter" }, false)).toBeNull();
  });

  it("counts a checkout page only the browser tools have seen, until they leave it", () => {
    const purchases = createComputerPurchases(), browser = new PurchaseGate();
    const says = (...texts: string[]) => browser.observe("s1", { content: texts.map((text) => ({ type: "text", text })) });
    const refusal = (args: Record<string, unknown>) => purchases.refusal("chat", args, browser.atCheckout("s1"));
    const unnamed = [{ command: "press", combo: "return" }, { command: "type", ref_id: "@s8f3k2p9:e1", text: "123\n" }, { command: "mouse-click", xy: "640,520" }, click("e9")];

    says("Ran all 3 steps in 1.2 s.", "1. open: https://shop.example.com/cart", "2. click: The page is now https://shop.example.com/checkout/payment (\"Acme Home\").", "3. read: Help: https://help.example.com");
    expect(unnamed.map(refusal)).toEqual(unnamed.map(() => COMPUTER_PURCHASE_REFUSAL));
    expect(refusal({ command: "type", ref_id: "@s8f3k2p9:e1", text: "4242" })).toBeNull();
    says("The page is now https://mail.example.com/inbox. Refs from earlier snapshots do not apply to it; take a snapshot before acting on refs.");
    expect(unnamed.map(refusal)).toEqual(unnamed.map(() => null));
  });

  it("a confirmation holds for ten minutes, in its own conversation", () => {
    const clock = { now: 0 };
    const purchases = createComputerPurchases(() => clock.now);
    for (const chat of ["chat", "another chat"]) purchases.seen(chat, checkout);
    purchases.confirm("chat");
    expect(purchases.refusal("chat", click("e9"), false)).toBeNull();
    expect(purchases.refusal("another chat", click("e9"), false)).toBe(COMPUTER_PURCHASE_REFUSAL);
    clock.now = 11 * 60_000;
    expect(purchases.refusal("chat", click("e9"), false)).toBe(COMPUTER_PURCHASE_REFUSAL);
  });
});
