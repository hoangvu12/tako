import { describe, expect, it } from "vite-plus/test";

import { createComputerScreens } from "./step-kind.ts";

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
const checkout = page("Checkout - Acme Home - Chromium", "shop.example.com/checkout/payment", { e7: "Apply", e9: "Place your order", e10: "Pay", e11: "" });
const click = (ref: string) => ({ command: "click", ref_id: `@s8f3k2p9:${ref}` });

function onScreen(seen: object, atCheckoutInBrowser = false) {
  const screens = createComputerScreens();
  screens.seen("chat", seen as ReturnType<typeof answer>);
  return async (args: Record<string, unknown>, chat = "chat") => {
    const step = await screens.sort(chat, args, async () => atCheckoutInBrowser);
    return "kind" in step ? step.kind : step.unread;
  };
}
const mail = page("Inbox - Chromium", "mail.example.com", { e2: "Send", e3: "Inbox", e4: "", e5: "Delete" });
const FIELD = "@s8f3k2p9:e1";

describe("a step on a computer", () => {
  it("only looks when it reads the screen, its windows or the clipboard", async () => {
    const kind = onScreen(mail);
    for (const step of [{ command: "snapshot", app: "chromium" }, { command: "screenshot" }, { command: "list-windows" }, { command: "get", ref_id: FIELD }, { command: "clipboard-get" }]) expect(await kind(step), JSON.stringify(step)).toBe("computer-look");
  });

  it("only moves when it opens, scrolls, types or presses a button that does", async () => {
    const kind = onScreen(mail);
    for (const step of [
      { command: "launch", app: "Notes" }, { command: "scroll", ref_id: FIELD }, { command: "type", ref_id: FIELD, text: "Hello" }, { command: "press", combo: "alt+tab" }, { command: "set-value", ref_id: FIELD, value: "a\nb" },
      { command: "press", combo: "cmd+c" }, { command: "press", combo: "shift+tab" }, { command: "right-click", ref_id: "@s8f3k2p9:e5" }, { command: "mouse-click", xy: "1,2", button: "right" },
      { command: "notification-action", index: 1, action: "Open" }, click("e1"), click("e3"),
    ]) expect(await kind(step), JSON.stringify(step)).toBe("computer-move");
  });

  it("commits when it presses Enter, a button that sends or deletes, or one nothing names", async () => {
    const kind = onScreen(mail);
    for (const step of [
      click("e2"), click("e4"), click("e42"), { ...click("e5"), command: "double-click" }, { command: "mouse-click", xy: "640,520" }, { command: "press", combo: "return" }, { command: "press", combo: "alt+f4" }, { command: "press", combo: "delete" }, { command: "press", combo: "#" }, { command: "type", ref_id: FIELD, text: "Hello\nthere" }, { command: "notification-action", index: 1, action: "إرسال" },
      { command: "type", ref_id: FIELD, text: "Hello\n" }, { command: "drag", from: "@s8f3k2p9:e2", to: "@s8f3k2p9:e3" }, { command: "close-app", app: "Notes" }, { command: "notification-action", index: 1, action: "Reply" }, { command: "brand-new" },
    ]) expect(await kind(step), JSON.stringify(step)).toBe("computer-commit");
  });
});

it("goes by a link's whole name", async () => {
  const kind = onScreen(answer({ tree: [["e1", "How to send money abroad"], ["e2", "Unsubscribe"]].map(([ref, name]) => ({ ref_id: `@s8f3k2p9:${ref}`, role: "link", name })) }));
  expect([await kind(click("e1")), await kind(click("e2"))]).toEqual(["computer-move", "computer-commit"]);
});

it("hides what is typed into a password field, now and in the press after it", async () => {
  const screens = createComputerScreens();
  screens.seen("chat", answer({ ref_id: "@s1:e1", role: "textfield", name: "Password" }));
  const typing = await screens.sort("chat", { command: "type", ref_id: "@s1:e1", text: "Hunter2zz\n" }, async () => false);
  expect(typing).toMatchObject({ kind: "computer-commit" });
  expect(JSON.stringify([typing, await screens.sort("chat", { command: "press", combo: "enter" }, async () => false)])).not.toContain("Hunter2zz");
});

it("carries what the bot typed with the press that may send it", async () => {
  const screens = createComputerScreens();
  screens.seen("chat", mail);
  const sort = (args: Record<string, unknown>) => screens.sort("chat", args, async () => false);
  await sort({ command: "type", ref_id: FIELD, text: "Hello Dana" });
  expect(await sort(click("e2"))).toMatchObject({ kind: "computer-commit", button: "Send", typed: { "Address and search bar": "Hello Dana" } });
});

describe("a purchase's last step on a computer", () => {
  it("is a press on a button that buys, and at a checkout also Enter and what nothing names", async () => {
    const kind = onScreen(checkout);
    for (const step of [click("e9"), click("e10"), click("e11"), click("e42"), { command: "mouse-click", xy: "640,520", headed: true }, { command: "press", combo: "ctrl+Return" }, { command: "type", ref_id: FIELD, text: "yes\n" }]) {
      expect(await kind(step), JSON.stringify(step)).toBe("buy");
    }
    for (const step of [{ command: "type", ref_id: FIELD, text: "4242" }, { command: "press", combo: "tab" }]) expect(await kind(step), JSON.stringify(step)).toBe("computer-move");
    expect(await kind(click("e9"), "another chat")).toBe("computer-commit");
  });

  it("rides on the person's yes only by a button that buys", async () => {
    const [shop, inbox] = [createComputerScreens(), createComputerScreens()];
    shop.seen("chat", checkout); inbox.seen("chat", mail);
    expect(await shop.sort("chat", click("e9"), async () => false)).not.toHaveProperty("besidesBuying");
    for (const step of [click("e11"), { command: "press", combo: "enter" }, { command: "mouse-click", xy: "1,2" }]) {
      expect(await shop.sort("chat", step, async () => false)).toMatchObject({ kind: "buy", besidesBuying: { kind: "computer-commit" } });
      expect(await inbox.sort("chat", step, async () => true)).toMatchObject({ kind: "buy", besidesBuying: { kind: "computer-commit" } });
    }
  });

  it("knows a checkout by its address, and by a button that buys at once", async () => {
    expect(await onScreen(page("Acme Home - Chromium", "shop.example.com/checkout", { e2: "Next" }))({ command: "press", combo: "enter" })).toBe("buy");
    const kettle = onScreen(page("Kettle - Chromium", "shop.example.com/p/kettle", { e2: "Add to cart", e4: "Buy now" }));
    expect(await kettle({ command: "mouse-click", xy: "10,20" })).toBe("buy");
    expect(await kettle(click("e2"))).toBe("computer-move");
  });

  it("leaves other windows alone while a checkout is open behind them", async () => {
    const kind = onScreen(answer([
      { id: "w-1", title: "Inbox - Mail", app_name: "mail", is_focused: true },
      { id: "w-2", title: "Checkout - Acme Home", app_name: "chromium", is_focused: false },
    ]));
    expect(await kind({ command: "mouse-click", xy: "10,20" })).toBe("computer-commit");
  });

  it("goes by what the bot's browser says of its page, whatever the screen was last seen to show", async () => {
    const [atCheckout, elsewhere] = [onScreen(mail, true), onScreen(mail)];
    for (const step of [{ command: "press", combo: "return" }, { command: "type", ref_id: FIELD, text: "123\n" }, { command: "mouse-click", xy: "640,520" }, click("e42")]) {
      expect([await atCheckout(step), await elsewhere(step)], step.command).toEqual(["buy", "computer-commit"]);
    }
    expect(await atCheckout({ command: "type", ref_id: FIELD, text: "4242" })).toBe("computer-move");
    expect(await atCheckout(click("e2"))).toBe("computer-commit");
  });
});
