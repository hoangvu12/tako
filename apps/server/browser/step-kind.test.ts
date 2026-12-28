import { Window } from "happy-dom";
import { afterEach, describe, expect, it } from "vite-plus/test";

import { controlResult } from "./control-step.ts";
import { BrowserPages, type StepKind } from "./step-kind.ts";

const open: Window[] = [];
afterEach(async () => { for (const window of open.splice(0)) await window.happyDOM.close(); });

function onPage(url: string, body = "", snapshot = "") {
  const window = new Window({ url, settings: { disableJavaScriptEvaluation: false } });
  open.push(window);
  window.document.body.innerHTML = body;
  window.document.elementFromPoint = ((x: number) => window.document.querySelector(`[data-x="${x}"]`)) as never;
  const pages = new BrowserPages();
  pages.observe("s", { content: [{ type: "text", text: snapshot }] });
  const text = (answer: unknown) => ({ content: [{ type: "text", text: String(answer) }] });
  const sort = (tool: string, args: object = {}) => pages.sort("s", `agent_browser_${tool}`, args, async (name, given) =>
    name === "agent_browser_control" ? controlResult({ words: window.document.querySelector(`[data-ref="${String(given.selector)}"]`)?.textContent ?? "" }) : text(name === "agent_browser_get_url" ? window.location.href : JSON.stringify(window.eval(String(given.script)))));
  return { window, sort, kind: async (tool: string, args: object = {}): Promise<StepKind> => (await sort(tool, args)).kind };
}

const MAIL = "https://mail.example/inbox", CHECKOUT = "https://shop.example/checkout";

describe("a step in the browser", () => {
  it("only looks when it opens a web address, scrolls or reads", async () => {
    const { kind } = onPage(MAIL);
    for (const [tool, args] of [
      ["open", { url: MAIL }], ["open", { url: "mail.example" }], ["open", { url: "localhost:3000/inbox" }], ["open", { url: "about:blank" }], ["tab_new", {}], ["scroll", { direction: "down" }], ["snapshot", {}], ["back", {}],
      ["batch", { steps: [{ do: "open", url: MAIL }, { do: "read" }] }],
    ] as const) expect(await kind(tool, args), `${tool} ${JSON.stringify(args)}`).toBe("browser-look");
  });

  it("only moves when it types, ticks, hovers, runs a reading script or opens anything but a web address", async () => {
    const { kind } = onPage(MAIL, "", '- textbox "Message" [ref=e1]\n- checkbox "Newest first" [ref=e2]\n- textbox [ref=e3]');
    for (const [tool, args] of [
      ["hover", { ref: "e1" }], ["type", { ref: "e1", text: "Hello" }], ["fill", { ref: "e1", text: "Hello\nthere" }], ["type", { ref: "e1", text: "Hello\nthere" }],
      ["click", { ref: "e1" }], ["click", { ref: "e2" }], ["click", { ref: "e3" }], ["check", { ref: "e2" }], ["select", { selector: "#sort", values: ["new"] }], ["press", { key: "Tab" }], ["press", { key: "Control+a" }], ["press", { key: "F5" }], ["press", { key: "Control+r" }], ["press", { key: "Alt+Tab" }],
      ["eval", { script: "document.title" }], ["open", { url: "javascript:send()" }], ["tab_new", { url: "file:///work/page.html" }],
      ["dialog", { accept: false }],
    ] as const) expect(await kind(tool, args), `${tool} ${JSON.stringify(args)}`).toBe("browser-move");
  });

  it("commits when it presses Enter or a button that sends, uploads, answers OK or runs a script", async () => {
    const { kind, sort } = onPage(MAIL, "", '- button "Send" [ref=e1]\n- textbox "Message" [ref=e2]\n- checkbox "Share with everyone" [ref=e3]');
    for (const [tool, args] of [
      ["click", { ref: "e1" }], ["click", { selector: "text=Send" }], ["click", { text: "Send" }], ["click", { selector: 'role=button[name="Send"]' }],
      ["press", { key: "Enter" }], ["press", { key: "Control+Enter" }], ["press", { key: "Space" }], ["type", { ref: "e2", text: "Hello\n" }], ["fill", { ref: "e2", text: "Hello", submit: true }],
      ["check", { ref: "e3" }], ["upload", { selector: "#file", files: ["/work/a.pdf"] }], ["dialog", { accept: true }], ["click", { selector: "text=Menu", dialog: "accept" }], ["eval", { script: "document.forms[0].submit()" }], ["drag", {}], ["new_thing", {}],
    ] as const) expect(await kind(tool, args), `${tool} ${JSON.stringify(args)}`).toBe("browser-commit");
    expect(await sort("click", { ref: "e1" })).toMatchObject({ page: MAIL, button: "Send" });
  });

  it("types a single key into a field, and commits with it anywhere else", async () => {
    const { kind, window } = onPage(MAIL, '<input id="q">');
    expect(await kind("press", { key: "#" })).toBe("browser-commit");
    window.document.querySelector("input")!.focus();
    expect(await kind("press", { key: "#" })).toBe("browser-move");
    expect(await kind("batch", { steps: [{ do: "press", key: "Escape" }, { do: "press", key: "#" }] })).toBe("browser-commit");
  });

  it("goes by the name of a box it ticks and by the choice it makes", async () => {
    const { sort } = onPage(MAIL, '<input type="checkbox" id="a" aria-label="Share with everyone"><input type="checkbox" id="b" aria-label="Newest first"><input type="checkbox" id="share-with-everyone"><select id="c" aria-label="Who can see this"></select>');
    expect(await sort("check", { selector: "#a" })).toMatchObject({ kind: "browser-commit", button: "Share with everyone" });
    expect(await sort("check", { selector: "#share-with-everyone" })).toMatchObject({ kind: "browser-commit" });
    expect(await sort("check", { selector: "#b" })).toMatchObject({ kind: "browser-move" });
    expect(await sort("select", { selector: "#c", values: ["Public"] })).toMatchObject({ kind: "browser-commit", button: "Who can see this: Public" });
    expect(await sort("select", { selector: "#c", values: ["Only me"] })).toMatchObject({ kind: "browser-move" });
  });

  it("goes by the whole button when the bot names a part of its words", async () => {
    const { sort } = onPage(MAIL, `<button>Send to <b>Dana</b></button><div style="cursor: pointer">Delete <span>Ada</span></div><button>➤</button>`);
    for (const [selector, button] of [["text=Dana", "Send to Dana"], ["button:has-text('Dana')", "Send to Dana"], ["getByText('Dana')", "Send to Dana"], ["text=Ada", "Delete Ada"], ["text=➤", "➤"], ["text=Bo", "Bo"]] as const) {
      expect(await sort("click", { selector }), selector).toMatchObject({ kind: "browser-commit", button });
    }
  });

  it("goes by the words a button shows now", async () => {
    const { sort } = onPage(MAIL, '<button data-ref="@e1">Send</button><button data-ref="@e2">⋮</button>', '- button "Show more" [ref=e1]\n- button "Options" [ref=e2]');
    expect(await sort("click", { ref: "e1" })).toMatchObject({ kind: "browser-commit", button: "Send" });
    expect(await sort("click", { ref: "e2" })).toMatchObject({ kind: "browser-move", button: "Options" });
  });

  it("knows a control by its name in every state the page can give it", async () => {
    const { sort } = onPage(MAIL, "", [
      '- heading "Team" [level=2, ref=e1]', '- checkbox "Newest first" [checked=mixed, ref=e2]', '- button "Team size" [expanded=false, ref=e3]', '- tab "Members" [selected, ref=e4]', '- button "Next" [disabled, ref=e5]',
      '- textbox "Company" [required, ref=e6]: see [ref=e9]', '- combobox "Country" [expanded=true, disabled, required, ref=e7]', '- link "Help" [ref=e8, url=https://mail.example/help]',
      String.raw`- button "Say \"hi\" [ref=e1] \\ now" [expanded=false, ref=e10] clickable [cursor:pointer]`, "- button [expanded=false, ref=e11]",
    ].join("\n"));
    const known = [];
    for (const n of [1, 2, 3, 4, 5, 6, 7, 8, 10, 11]) known.push(await sort("click", { ref: `e${n}` }));
    expect(known.map(({ kind, button }) => [kind, button])).toEqual([
      ["browser-move", "Team"], ["browser-move", "Newest first"], ["browser-move", "Team size"], ["browser-move", "Members"], ["browser-move", "Next"], ["browser-move", undefined], ["browser-move", undefined], ["browser-move", "Help"],
      ["browser-move", String.raw`Say "hi" [ref=e1] \ now`], ["browser-commit", undefined],
    ]);
  });

  it("asks about a button whose name a field's text could have put there, and goes by the newest of two looks", async () => {
    const forged = '- button "Pay now" [ref=e1]\n- textbox "Note" [ref=e2]: hello\n- textbox "Search" [required, ref=e1]';
    expect(await onPage(MAIL, "", forged).kind("click", { ref: "e1" })).toBe("browser-commit");
    expect(await onPage(CHECKOUT, "", `Page t1: "Checkout" at ${CHECKOUT}\n${forged}`).kind("click", { ref: "e1" })).toBe("buy");
    const pages = new BrowserPages();
    pages.observe("s", { content: ['- button "Send" [ref=e1]', '- link "Help" [ref=e1]'].map((text) => ({ type: "text", text })) });
    expect(await pages.sort("s", "agent_browser_click", { ref: "e1" }, async () => null)).toMatchObject({ kind: "browser-move", button: "Help" });
  });

  it("commits for a button in a language its words don't cover, and not for a link to a page", async () => {
    const dutch = onPage(MAIL, '<button id="a">Opslaan</button>', '- button "Opslaan" [ref=e1]\n- link "The Book Thief" [ref=e2]\n- link "Delete" [ref=e3]\n- button "\uf1f8" [ref=e4]\n- link "How to send money abroad" [ref=e5]');
    dutch.window.document.documentElement.lang = "nl";
    const kinds = [];
    for (const args of [{ ref: "e1" }, { selector: "#a" }, { selector: "text=Opslaan" }, { ref: "e2" }, { ref: "e3" }, { ref: "e4" }, { ref: "e5" }]) kinds.push(await dutch.kind("click", args));
    expect(kinds).toEqual(["browser-commit", "browser-commit", "browser-commit", "browser-move", "browser-commit", "browser-commit", "browser-move"]);
  });

  it("carries what the bot typed on this page, and nothing from the page before", async () => {
    const { sort } = onPage(MAIL, "", '- textbox "Message" [ref=e1]\n- button "Send" [ref=e2]');
    await sort("fill", { ref: "e1", text: "First" });
    await sort("type", { selector: "#to", text: "Dana" });
    expect((await sort("click", { ref: "e2" })).typed).toEqual({ "Message": "First", "#to": "Dana" });
    await sort("fill", { ref: "e1", text: "Second" });
    expect((await sort("press", { key: "Enter" })).typed).toEqual({ "Message": "Second", "#to": "Dana" });
    await sort("open", { url: MAIL });
    expect((await sort("press", { key: "Enter" })).typed).toEqual({});
  });

  it("commits when nothing names the button it presses", async () => {
    const { kind } = onPage(MAIL, '<button data-x="1"><svg></svg></button>', "- button [ref=e1]");
    for (const args of [{ ref: "e1" }, { ref: "e9" }, { x: 1, y: 5 }, { selector: "button" }, { selector: "#gone" }, { selector: '.row:has-text("Next") button' }]) {
      expect(await kind("click", args), JSON.stringify(args)).toBe("browser-commit");
    }
  });

  it("reads the button's name from the page when the bot gives a place or a CSS selector", async () => {
    const { kind } = onPage(MAIL, `<button data-x="1" id="a" aria-label="Send"><i data-x="2"></i></button><a data-x="3" id="b" href="#">Next page</a>
      <button data-x="4" id="c" name="menu">Delete</button><input data-x="5" id="d" value="Send"><input data-x="6" id="e" type="submit" value="Search">
      <button data-x="7" id="f" title="Menu"></button><span id="l">Sort</span><button data-x="8" id="g" aria-labelledby="l"></button><input data-x="9" id="h" type="checkbox"><button data-x="10" id="i" aria-label="Menu"></button>`);
    for (const [x, selector, expected] of [[1, "#a", "browser-commit"], [2, "#a i", "browser-commit"], [3, "#b", "browser-move"], [4, "[name=menu]", "browser-commit"], [5, "#d", "browser-move"],
      [6, "#e", "browser-move"], [7, "#f", "browser-move"], [8, "#g", "browser-move"], [9, "#h", "browser-move"], [10, "#i", "browser-move"]] as const) {
      expect([await kind("click", { x, y: 5 }), await kind("click", { selector })], selector).toEqual([expected, expected]);
    }
  });

  it("counts several steps as one, by the one that does most, and doesn't name a later page's button from this one", async () => {
    const { sort } = onPage(MAIL, '<button id="next">Next</button>', '- button "Send" [ref=e1]\n- button "Menu" [ref=e2]');
    const steps = (...steps: object[]) => sort("batch", { steps });
    expect(await steps({ do: "scroll" }, { do: "click", ref: "e2" })).toMatchObject({ kind: "browser-move" });
    expect(await steps({ do: "click", ref: "e2" }, { do: "click", ref: "e1" })).toMatchObject({ kind: "browser-commit", button: "Send" });
    expect(await steps({ do: "click", selector: "#next" })).toMatchObject({ kind: "browser-move" });
    expect(await steps({ do: "open", url: MAIL }, { do: "click", selector: "#next" })).toMatchObject({ kind: "browser-commit" });
    for (const moves of [{ do: "open", url: MAIL }, { do: "snapshot" }]) expect(await steps(moves, { do: "click", ref: "e2" })).toMatchObject({ kind: "browser-commit" });
  });
});

it("asks an open dialog's page nothing, since that would answer it", async () => {
  const asked: string[] = [];
  const pages = new BrowserPages();
  for (const [tool, args] of [["agent_browser_dialog", { accept: true }], ["agent_browser_click", { selector: "#go", dialog: "accept" }]] as const) {
    expect(await pages.sort("s", tool, args, async (name) => { asked.push(name); })).toMatchObject({ kind: "browser-commit" });
  }
  expect(asked).toEqual([]);
});

describe("a purchase's last step in the browser", () => {
  it("is a press on a button that buys, by ref, selector, text or place", async () => {
    const { kind } = onPage("https://shop.example/kettle", '<button data-x="1">Buy now</button>', '- button "Buy now" [ref=e2]\n- button "Add to cart" [ref=e3]');
    for (const args of [{ ref: "e2" }, { selector: "@e2" }, { element: "e2" }, { selector: "[ref=e2]" }, { selector: 'button:has-text("Buy now")' }, { selector: "#place-order" }, { text: "Place order" }, { x: 1, y: 5 }]) {
      expect(await kind("click", args), JSON.stringify(args)).toBe("buy");
    }
    expect(await kind("click", { ref: "e3" })).toBe("browser-move");
    expect(await kind("batch", { steps: [{ do: "scroll" }, { action: "agent_browser_click", ref: "e2" }] })).toBe("buy");
  });

  it("stays one when the click also answers OK to a dialog, and when a script presses it", async () => {
    const { sort } = onPage(CHECKOUT, "", `Page t1: "Checkout" at ${CHECKOUT}\n- button "Place your order" [ref=e1]`);
    for (const [tool, args] of [["click", { ref: "e1", dialog: "accept" }], ["click", { selector: "button.go", dialog: "accept" }], ["dialog", { accept: true }], ["eval", { script: "document.querySelector('form button').click()" }]] as const) {
      expect(await sort(tool, args), JSON.stringify(args)).toMatchObject({ kind: "buy" });
    }
  });

  it("goes by the button's id as well as by its label", async () => {
    const { kind } = onPage(CHECKOUT, '<button id="place_order">Tiếp</button><button id="other">Tiếp</button>');
    expect([await kind("click", { selector: "#place_order" }), await kind("click", { selector: "#other" })]).toEqual(["buy", "browser-move"]);
  });

  it("is one when the bot names the button by a part of its words, or no longer knows the page it presses on", async () => {
    const { sort } = onPage(CHECKOUT, "<button>Pay <b>$45.00</b></button><button>Details</button>");
    for (const selector of ["text=$45.00", "button:has-text('45.00')", "getByText('45.00')", "text=Gone"]) {
      expect(await sort("click", { selector }), selector).toMatchObject({ kind: "buy" });
    }
    expect(await sort("click", { selector: "text=Det" })).toMatchObject({ kind: "browser-move", button: "Details" });
    expect(await sort("batch", { steps: [{ do: "click", selector: "text=Details" }, { do: "click", selector: "text=$45.00" }] })).toMatchObject({ kind: "buy", button: "$45.00" });
  });

  it("counts each purchase in one call", async () => {
    const { sort } = onPage("https://shop.example/kettle", "", '- button "Buy now" [ref=e1]');
    expect(await sort("batch", { steps: [{ do: "click", ref: "e1" }, { do: "click", ref: "e1" }] })).toMatchObject({ kind: "buy", purchases: 2 });
  });

  it("is also Enter, or a place nothing names, on a checkout page", async () => {
    for (const [url, expected] of [[CHECKOUT, "buy"], [MAIL, "browser-commit"]] as const) {
      const { kind } = onPage(url, '<button data-x="1"><svg></svg></button>', '- textbox "Card number" [ref=e3]\n- button "Pay" [ref=e4]');
      for (const [tool, args] of [["press", { key: "Enter" }], ["press", { keys: "Return" }], ["type", { ref: "e3", text: "4242\n" }], ["fill", { ref: "e3", text: "4242", submit: true }], ["click", { x: 1, y: 5 }], ["click", { ref: "e4" }]] as const) {
        expect(await kind(tool, args), `${tool} at ${url}`).toBe(expected);
      }
      expect(await kind("fill", { ref: "e3", text: "4242" })).toBe("browser-move");
    }
  });

  it("goes by the page that is open now, not by the one the bot last read", async () => {
    const seenAtCheckout = 'Page t1: "Checkout" at https://shop.example/checkout\n- button "Pay" [ref=e1]';
    expect(await onPage(MAIL, "", seenAtCheckout).kind("click", { ref: "e1" })).toBe("browser-commit");
    expect(await onPage(CHECKOUT, "", '- button "Pay" [ref=e1]').kind("click", { ref: "e1" })).toBe("buy");
  });
});

describe("the addresses of a bot's tabs", () => {
  const seen = (...texts: string[]) => {
    const pages = new BrowserPages();
    for (const text of texts) pages.observe("s", { content: [{ type: "text", text }] });
    return pages;
  };

  it("say whether it is at a checkout, as the browser's own answer does", () => {
    const shop = "https://shop.example/product/1", payment = 'Page t1: "Checkout" at https://shop.example/step-3';
    for (const [before, now, atCheckout] of [
      [shop, CHECKOUT, true], [payment, shop, false], [payment, "https://shop.example/step-3", true], [payment, "about:blank", true], [payment, "chrome-error://chromewebdata/", true], [shop, "about:blank", false],
    ] as const) {
      const looked = seen(before);
      looked.seeTabs("s", [now]);
      expect([seen(before, now).atCheckout("s"), looked.atCheckout("s")], `${before}, then ${now}`).toEqual([atCheckout, atCheckout]);
    }
  });

  it("count a checkout among several, and leave the page last seen when there are none", () => {
    const pages = seen("https://shop.example/product/1");
    for (const [tabs, atCheckout] of [[[], false], [["https://news.example/", CHECKOUT], true], [[], true], [["https://news.example/"], false]] as const) {
      pages.seeTabs("s", [...tabs]);
      expect(pages.atCheckout("s"), tabs.join()).toBe(atCheckout);
    }
  });
});
