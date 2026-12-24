import { describe, expect, it } from "vite-plus/test";

import { COMPUTER_PURCHASE_REFUSAL, createComputerPurchases } from "./computer-purchase.ts";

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
    expect(purchases.refusal("chat", click("e9"))).toBe(COMPUTER_PURCHASE_REFUSAL);
    expect(purchases.refusal("chat", click("e10"))).toBe(COMPUTER_PURCHASE_REFUSAL);
    expect(purchases.refusal("chat", click("e7"))).toBeNull();
    expect(purchases.refusal("chat", { command: "snapshot", app: "chromium" })).toBeNull();
    expect(purchases.refusal("another chat", click("e9"))).toBeNull();
  });

  it("on a checkout page refuses what it can't name: a point, a ref nobody read, Enter and a typed line break", () => {
    const purchases = createComputerPurchases();
    purchases.seen("chat", checkout);
    expect(purchases.refusal("chat", { command: "mouse-click", xy: "640,520", headed: true })).toBe(COMPUTER_PURCHASE_REFUSAL);
    expect(purchases.refusal("chat", click("e42"))).toBe(COMPUTER_PURCHASE_REFUSAL);
    expect(purchases.refusal("chat", { command: "press", combo: "ctrl+Return" })).toBe(COMPUTER_PURCHASE_REFUSAL);
    expect(purchases.refusal("chat", { command: "type", ref_id: "@s8f3k2p9:e1", text: "yes\n" })).toBe(COMPUTER_PURCHASE_REFUSAL);
    expect(purchases.refusal("chat", { command: "type", ref_id: "@s8f3k2p9:e1", text: "4242" })).toBeNull();
    expect(purchases.refusal("chat", { command: "press", combo: "tab" })).toBeNull();
  });

  it("knows a checkout by its address, and by a button that buys at once", () => {
    const address = createComputerPurchases();
    address.seen("chat", page("Acme Home - Chromium", "shop.example.com/checkout", { e2: "Next" }));
    expect(address.refusal("chat", { command: "press", combo: "enter" })).toBe(COMPUTER_PURCHASE_REFUSAL);
    const button = createComputerPurchases();
    button.seen("chat", page("Kettle - Chromium", "shop.example.com/p/kettle", { e2: "Add to cart", e4: "Buy now" }));
    expect(button.refusal("chat", { command: "mouse-click", xy: "10,20" })).toBe(COMPUTER_PURCHASE_REFUSAL);
    expect(button.refusal("chat", click("e2"))).toBeNull();
  });

  it("leaves other windows alone, also while a checkout is open behind them", () => {
    const purchases = createComputerPurchases();
    purchases.seen("chat", answer([
      { id: "w-1", title: "Inbox - Mail", app_name: "mail", is_focused: true },
      { id: "w-2", title: "Checkout - Acme Home", app_name: "chromium", is_focused: false },
    ]));
    expect(purchases.refusal("chat", { command: "mouse-click", xy: "10,20" })).toBeNull();
    expect(purchases.refusal("chat", { command: "press", combo: "enter" })).toBeNull();
  });

  it("a confirmation holds for ten minutes, in its own conversation", () => {
    const clock = { now: 0 };
    const purchases = createComputerPurchases(() => clock.now);
    for (const chat of ["chat", "another chat"]) purchases.seen(chat, checkout);
    purchases.confirm("chat");
    expect(purchases.refusal("chat", click("e9"))).toBeNull();
    expect(purchases.refusal("another chat", click("e9"))).toBe(COMPUTER_PURCHASE_REFUSAL);
    clock.now = 11 * 60_000;
    expect(purchases.refusal("chat", click("e9"))).toBe(COMPUTER_PURCHASE_REFUSAL);
  });
});
