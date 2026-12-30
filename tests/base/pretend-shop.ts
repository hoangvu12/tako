import type { Turn } from "./pretend-ai.ts";
import { PretendWebsite } from "./pretend-website.ts";

const BUTTONS = {
  "shows the cart again": `<form method="post" action="/order"><button>Place order</button></form>`,
  "shows no change": `<button onclick="fetch('/order', { method: 'POST' })">Place order</button>`,
};

const BANNER = `<div style="position:fixed;inset:0;background:white">We use cookies <button onclick="this.parentElement.remove()">Close</button></div>`;

export class PretendShop {
  asks: string;
  afterAnOrder: keyof typeof BUTTONS = "shows the cart again";
  hasABannerOverTheButton = false;
  #froze?: PromiseWithResolvers<void>;
  readonly #name: string;
  readonly #site: PretendWebsite;

  constructor(name: string, asks: string) {
    this.asks = asks;
    this.#name = name;
    this.#site = new PretendWebsite(name, {
      "/checkout": () => `<title>Checkout</title><h1>Your cart</h1><p>1 Tea</p><p>Total ${this.asks}</p>${BUTTONS[this.afterAnOrder]}<p>Orders so far: ${this.orders}</p>${this.hasABannerOverTheButton ? BANNER : ""}`,
      "/order": async () => {
        await this.#froze?.promise;
        return { goesTo: "/checkout" };
      },
    });
  }

  async opens(): Promise<void> {
    await this.#site.opens();
  }

  freezesAfterTheNextOrder(): void {
    this.#froze = Promise.withResolvers();
  }

  thaws(): void {
    this.#froze?.resolve();
  }

  get orders(): number {
    return this.#site.got.length;
  }

  async isVisitedBy(turn: Turn): Promise<string> {
    return await turn.uses("control", { steps: [{ do: "open", url: this.#site.address("/checkout") }] });
  }

  async isConfirmedBy(turn: Turn): Promise<string> {
    const confirms = () => turn.uses("confirm_purchase", { summary: { merchant: this.#name, items: [{ name: "Tea", quantity: 1 }], total: this.asks } });
    const said = await confirms(), blocked = /call ask_about_blocked_step with block "(\w+)"/.exec(said);
    if (!blocked) return said;
    await turn.uses("ask_about_blocked_step", { block: blocked[1] });
    return await confirms();
  }

  async getsPressed(turn: Turn, button = "Place order"): Promise<string> {
    return await turn.uses("control", { steps: [{ do: "press", name: button }] });
  }
}
