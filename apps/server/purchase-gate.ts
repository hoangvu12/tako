const PURCHASE_PASS_MS = 10 * 60_000;

export const PURCHASE_REFUSAL = "Tako did not click this: it looks like the last step of a purchase, which has to be confirmed first. Call confirm_purchase with the order summary you can see on this page (items and quantities, total with shipping, masked payment method, delivery address, expected delivery). It confirms at once when the person already allowed this purchase, else it shows them a card and waits for their tap; once it is confirmed, take this step again. If they cancel, do not buy.";

export const COMPUTER_PURCHASE_REFUSAL = "Tako did not do this: the screen or your browser is at the last step of a purchase or payment, which has to be confirmed first. Call confirm_purchase with the order summary on screen (items and quantities, total with shipping, masked payment method, delivery address, expected delivery). It confirms at once when the person already allowed this purchase, else it shows them a card and waits for their tap; once it is confirmed, take this step again. If they cancel, do not buy. If this step has nothing to do with it, open another page in that browser tab first.";

export const ONE_PURCHASE_A_CALL = "Tako ran none of these steps: more than one of them could finish a purchase, and Tako confirms one purchase at a time. Send the steps before the first of them as one call, then that step as a call of its own.";

interface Pass {
  keys: string[];
  until: number;
}

interface PurchaseStep {
  kind: string;
  button?: string;
  besidesBuying?: { kind: string; button?: string };
}

export class PurchaseGate {
  readonly #passes = new Map<string, Pass>();
  /** A pass a call is using: given back when that call fails, since nothing was bought. */
  readonly #using = new Map<string, Pass>();

  /** One purchase was confirmed: the first buying step goes ahead, once, whether it comes from the conversation's apps, its computer or its browser session. */
  grant(...keys: string[]): void {
    this.#store({ keys, until: Date.now() + PURCHASE_PASS_MS });
  }

  spend(key: string): boolean {
    const pass = this.#passes.get(key);
    if (!pass) return false;
    for (const one of pass.keys) if (this.#passes.get(one) === pass) this.#passes.delete(one);
    if (pass.until <= Date.now()) return false;
    this.#using.set(key, pass);
    return true;
  }

  stepEnded(key: string, worked: boolean): void {
    const using = this.#using.get(key);
    this.#using.delete(key);
    if (using && !worked) this.#store(using);
  }

  async askBeyondYes<Step extends PurchaseStep>(key: string, step: Step, ask: (step: Step) => Promise<string | null>): Promise<string | null> {
    const confirmed = step.kind === "buy" && this.spend(key), { besidesBuying } = step;
    if (confirmed && !besidesBuying) return null;
    const refusal = await ask(confirmed ? { ...step, button: undefined, ...besidesBuying } : step);
    if (confirmed && refusal !== null) this.stepEnded(key, false);
    return refusal;
  }

  #store(pass: Pass): void {
    for (const key of pass.keys) this.#passes.set(key, pass);
  }
}

/** One per server: confirm_purchase grants by the conversation and its browser session. */
export const purchaseGate = new PurchaseGate();
