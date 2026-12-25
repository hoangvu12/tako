import { Window } from "happy-dom";
import { describe, expect, it } from "vite-plus/test";

import { pointName, pointNameScript, PURCHASE_REFUSAL, PurchaseGate, purchaseGate, purchaseRefusal, withPointNames } from "./purchase-gate.ts";

const checkout = {
  content: [{ type: "text", text: 'Page t1: "Checkout" at https://shop.example/checkout\n- textbox "Card number" [ref=e3]\n- button "Apply" [ref=e4]\n- button "Place your order" [ref=e7]' }],
};
const agentBrowserSnapshot = { content: [{ type: "text", text: "https://shop.example/product/1\n- button \"Buy now\" [ref=e2]\n- button \"Add to cart\" [ref=e3]" }] };

function at(page: unknown, now = { t: 0 }) {
  const gate = new PurchaseGate(() => now.t);
  gate.observe("s1", page);
  return { gate, now };
}

describe("the browser's purchase gate", () => {
  it("refuses Place order by ref until the person confirmed, then lets exactly one through", () => {
    const { gate } = at(checkout);
    expect(gate.check("s1", "agent_browser_click", { ref: "e4" })).toBeNull();
    expect(gate.check("s1", "agent_browser_click", { ref: "e7" })).toBe(PURCHASE_REFUSAL);
    gate.grant("s1");
    expect(gate.check("s1", "agent_browser_click", { ref: "e7" })).toBeNull();
    gate.observe("s1", { content: [{ type: "text", text: "Clicked e7." }] });
    expect(gate.check("s1", "agent_browser_click", { ref: "e7" })).toBe(PURCHASE_REFUSAL);
  });

  it("gives the confirmation back when the click failed", () => {
    const { gate } = at(checkout);
    gate.grant("s1");
    expect(gate.check("s1", "agent_browser_click", { ref: "e7" })).toBeNull();
    gate.observe("s1", { isError: true, content: [{ type: "text", text: "The element is covered." }] });
    expect(gate.check("s1", "agent_browser_click", { ref: "e7" })).toBeNull();
  });

  it("reads agent-browser's @refs, selectors and text, Enter on a checkout page and a batch step", () => {
    const { gate } = at(agentBrowserSnapshot);
    expect(gate.check("s1", "agent_browser_click", { selector: "@e2" })).toBe(PURCHASE_REFUSAL);
    expect(gate.check("s1", "agent_browser_click", { selector: "@e3" })).toBeNull();
    expect(gate.check("s1", "agent_browser_click", { selector: 'button:has-text("Buy now")' })).toBe(PURCHASE_REFUSAL);
    expect(gate.check("s1", "agent_browser_click", { selector: "#place-order" })).toBe(PURCHASE_REFUSAL);
    expect(gate.check("s1", "agent_browser_click", { text: "Place order" })).toBe(PURCHASE_REFUSAL);
    expect(gate.check("s1", "agent_browser_press", { key: "Enter" })).toBeNull();

    const onCheckout = at(checkout).gate;
    expect(onCheckout.check("s1", "agent_browser_press", { key: "Enter" })).toBe(PURCHASE_REFUSAL);
    expect(onCheckout.check("s1", "agent_browser_fill", { ref: "e3", text: "4242", submit: true })).toBe(PURCHASE_REFUSAL);
    expect(onCheckout.check("s1", "agent_browser_fill", { ref: "e3", text: "4242" })).toBeNull();
    expect(onCheckout.check("s1", "agent_browser_batch", { steps: [{ do: "fill", ref: "e3", text: "4242" }, { do: "click", ref: "e7" }] })).toBe(PURCHASE_REFUSAL);
    expect(onCheckout.check("s1", "agent_browser_batch", { steps: [{ do: "open", url: "https://shop.example/search" }, { do: "press", key: "Enter" }] })).toBeNull();
  });

  it("reads a step and its arguments under every name the browser takes them", () => {
    const { gate } = at(checkout);
    for (const [name, args] of [
      ["agent_browser_click", { element: "e7" }],
      ["agent_browser_click", { selector: "[ref=e7]" }],
      ["agent_browser_press", { keys: "Enter" }],
      ["agent_browser_press", { key: "Return" }],
      ["agent_browser_type", { ref: "e3", text: "4242\n" }],
      ["agent_browser_batch", { steps: [{ action: "agent_browser_click", ref: "e7" }] }],
    ] as const) expect(gate.check("s1", name, args), JSON.stringify(args)).toBe(PURCHASE_REFUSAL);
    expect(gate.check("s1", "agent_browser_type", { ref: "e3", text: "4242" })).toBeNull();
  });

  it("goes by the page that is open now where the address decides, not by the one the bot last read", async () => {
    purchaseGate.observe("s-now", { content: [{ type: "text", text: 'Acme Home\n- textbox "Security code" [ref=e1]\n- button "Pay" [ref=e2]' }] });
    const openIs = (address: string) => async (tool: string) => ({ content: [{ type: "text", text: tool === "agent_browser_get_url" ? address : "" }] });
    for (const call of [
      { name: "agent_browser_press", arguments: { key: "Enter" } },
      { name: "agent_browser_click", arguments: { ref: "e2" } },
      { name: "agent_browser_batch", arguments: { steps: [{ do: "fill", ref: "e1", text: "123" }, { do: "click", ref: "e2" }] } },
    ]) {
      expect(await purchaseRefusal("s-now", call, openIs("https://shop.example/checkout")), call.name).toBe(PURCHASE_REFUSAL);
      expect(await purchaseRefusal("s-now", call, openIs("https://shop.example/bills")), call.name).toBeNull();
    }
    purchaseGate.forget("s-now");
  });

  it("decides by the address a tab is at as it does by the one the browser names", () => {
    const shop = "https://shop.example/product/1", payment = 'Page t1: "Checkout" at https://shop.example/step-3';
    for (const [seen, now, atCheckout] of [
      [shop, "https://shop.example/checkout", true],
      [payment, shop, false],
      [payment, "https://shop.example/step-3", true],
      [payment, "about:blank", true],
      [payment, "chrome-error://chromewebdata/", true],
      [shop, "about:blank", false],
    ] as const) {
      const [asked, looked] = [new PurchaseGate(), new PurchaseGate()];
      for (const gate of [asked, looked]) gate.observe("s1", { content: [{ type: "text", text: seen }] });
      asked.observe("s1", { content: [{ type: "text", text: now }] });
      looked.seeTabs("s1", [now]);
      expect([asked.atCheckout("s1"), looked.atCheckout("s1")], `${seen}, then ${now}`).toEqual([atCheckout, atCheckout]);
    }
  });

  it("counts a checkout among several addresses, and stays with the page last seen when there is none", () => {
    const { gate } = at(agentBrowserSnapshot);
    gate.seeTabs("s1", []);
    expect(gate.atCheckout("s1")).toBe(false);
    gate.seeTabs("s1", ["https://news.example/", "https://shop.example/checkout"]);
    expect(gate.atCheckout("s1")).toBe(true);
    gate.seeTabs("s1", []);
    expect(gate.atCheckout("s1")).toBe(true);
    gate.seeTabs("s1", ["https://news.example/"]);
    expect(gate.atCheckout("s1")).toBe(false);
  });

  it("names a click by point from the page and gates it like a ref; one it cannot name counts on a checkout page", async () => {
    const answer = (name: string | null) => async () => name;
    const { gate } = at(agentBrowserSnapshot);
    const named = (name: string | null, args: Record<string, unknown> = { x: 300, y: 420 }) => withPointNames("agent_browser_click", args, answer(name));
    expect(gate.check("s1", "agent_browser_click", await named("Buy now"))).toBe(PURCHASE_REFUSAL);
    expect(gate.check("s1", "agent_browser_click", await named("Add to cart"))).toBeNull();
    expect(gate.check("s1", "agent_browser_click", await named(null))).toBeNull();
    const onCheckout = at(checkout).gate;
    expect(onCheckout.check("s1", "agent_browser_click", await named(null))).toBe(PURCHASE_REFUSAL);
    expect(onCheckout.check("s1", "agent_browser_click", await named("Apply"))).toBeNull();
    const batch = await withPointNames("agent_browser_batch", { steps: [{ do: "click", x: 10, y: 20 }] }, answer("Place your order"));
    expect(onCheckout.check("s1", "agent_browser_batch", batch)).toBe(PURCHASE_REFUSAL);
    expect(await withPointNames("agent_browser_click", { ref: "e2" }, answer("Buy now"))).toEqual({ ref: "e2" });
  });

  it("holds a click by point on a control without words on a checkout page, and lets one into an empty field through", async () => {
    const window = new Window({ url: "https://shop.example/checkout", settings: { disableJavaScriptEvaluation: false } });
    window.document.body.innerHTML = '<button><svg></svg></button><input name="card">';
    const [button, field] = [window.document.querySelector("svg"), window.document.querySelector("input")];
    window.document.elementFromPoint = ((x: number) => (x === 1 ? button : field)) as never;
    const nameAt = async (x: number, y: number) => pointName({ content: [{ type: "text", text: String(window.eval(pointNameScript(x, y))) }] });
    const click = async (x: number) => at(checkout).gate.check("s1", "agent_browser_click", await withPointNames("agent_browser_click", { x, y: 5 }, nameAt));
    expect(await click(1)).toBe(PURCHASE_REFUSAL);
    expect(await click(2)).toBeNull();
    await window.happyDOM.close();
  });

  it("reads the name the page script returned through an eval result", () => {
    expect(pointName({ content: [{ type: "text", text: "TAKO_HIT:Place%20order:END" }] })).toBe("Place order");
    expect(pointName({ content: [{ type: "text", text: JSON.stringify({ result: "TAKO_HIT:Pay%20%2445:END" }) }] })).toBe("Pay $45");
    expect(pointName({ content: [{ type: "text", text: JSON.stringify({ result: "TAKO_HIT:Buy%20Ann's%20kettle:END" }) }] })).toBe("Buy Ann's kettle");
    expect(pointName({ content: [{ type: "text", text: "TAKO_HIT::END" }] })).toBeNull();
    expect(pointName({ isError: true, content: [{ type: "text", text: "agent_browser_eval is refused here" }] })).toBeNull();
    expect(pointNameScript(12.5, 40)).toContain("elementFromPoint(12.5, 40)");
  });

  it("a confirmation lasts ten minutes and stays with its own browser", () => {
    const { gate, now } = at(checkout);
    gate.observe("s2", checkout);
    gate.grant("s1");
    expect(gate.check("s2", "agent_browser_click", { ref: "e7" })).toBe(PURCHASE_REFUSAL);
    now.t = 11 * 60_000;
    expect(gate.check("s1", "agent_browser_click", { ref: "e7" })).toBe(PURCHASE_REFUSAL);
  });
});
