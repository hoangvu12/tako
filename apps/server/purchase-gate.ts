/** How long one confirmation lets the browser finish the purchase it covers. */
export const PURCHASE_PASS_MS = 10 * 60_000;

export const PURCHASE_REFUSAL = "Tako did not click this: it looks like the last step of a purchase, which needs the person's confirmation first. Call confirm_purchase with the order summary you can see on this page (items and quantities, total with shipping, masked payment method, delivery address, expected delivery). It shows the person a card and waits for their tap; once they confirm, take this step again. If they cancel, do not buy.";

export const COMPUTER_PURCHASE_REFUSAL = "Tako did not do this: the screen or your browser is at the last step of a purchase or payment, which needs the person's confirmation first. Call confirm_purchase with the order summary on screen (items and quantities, total with shipping, masked payment method, delivery address, expected delivery). It shows the person a card and waits for their tap; once they confirm, take this step again. If they cancel, do not buy. If this step has nothing to do with it, open another page in that browser tab first.";

export const ONE_PURCHASE_A_CALL = "Tako ran none of these steps: more than one of them could finish a purchase, and the person confirms one purchase at a time. Send the steps before the first of them as one call, then that step as a call of its own.";

export class PurchaseGate {
  readonly #passes = new Map<string, number>();
  /** A pass a call is using: given back when that call fails, since nothing was bought. */
  readonly #using = new Map<string, number>();
  readonly #now: () => number;

  constructor(now: () => number = Date.now) {
    this.#now = now;
  }

  /** The person confirmed a purchase for this browser session: its next purchase step goes ahead, once. */
  grant(session: string, ms = PURCHASE_PASS_MS): void {
    this.#passes.set(session, this.#now() + ms);
  }

  confirmed(session: string): boolean {
    return (this.#passes.get(session) ?? 0) > this.#now();
  }

  revoke(session: string): void {
    this.#passes.delete(session);
  }

  spend(session: string): boolean {
    const until = this.#passes.get(session);
    this.#passes.delete(session);
    if (until === undefined || until <= this.#now()) return false;
    this.#using.set(session, until);
    return true;
  }

  stepEnded(session: string, worked: boolean): void {
    const using = this.#using.get(session);
    this.#using.delete(session);
    if (using !== undefined && !worked) this.#passes.set(session, using);
  }
}

export const computerPurchases = new PurchaseGate();

/** One per server: a browser session belongs to one bot profile, and confirm_purchase grants by that session. */
export const purchaseGate = new PurchaseGate();
