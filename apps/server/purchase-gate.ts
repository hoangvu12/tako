const PURCHASE_PASS_MS = 10 * 60_000;

export const PURCHASE_REFUSAL = "Tako did not click this: it looks like the last step of a purchase, which has to be confirmed first. Call confirm_purchase with the order summary you can see on this page (items and quantities, total with shipping, masked payment method, delivery address, expected delivery). It confirms at once when the person already allowed this purchase, else it shows them a card and waits for their tap; once it is confirmed, take this step again. If they cancel, do not buy.";

export const COMPUTER_PURCHASE_REFUSAL = "Tako did not do this: the screen or your browser is at the last step of a purchase or payment, which has to be confirmed first. Call confirm_purchase with the order summary on screen (items and quantities, total with shipping, masked payment method, delivery address, expected delivery). It confirms at once when the person already allowed this purchase, else it shows them a card and waits for their tap; once it is confirmed, take this step again. If they cancel, do not buy. If this step has nothing to do with it, open another page in that browser tab first.";

export const totalNotOnPage = (total: string): string => `Tako did not click this: it can't find the total you gave, ${total}, on the page. Do not pay. Leave it prepared, and ask the person in your message, with the total you see now.`;

export const anotherTotal = (total: string): string => `Tako did not click this: the page shows another total than ${total}, the one that was confirmed. Nothing was paid, and that confirmation is used up. Read what the page charges now. Tell the person in one sentence that nothing was paid yet and that the total is now another one, then call confirm_purchase again with that total. Once it is confirmed, take this step again. If they cancel, do not buy.`;

export const PAY_ALONE_IN_A_LIST = "Tako did not take this step: the step that pays has to be a call of its own, not one of several steps or part of a script, so that Tako can compare the total on the page right before it. The purchase is still confirmed. Look at the total, then send that step alone.";

export const PAY_ALONE = "Tako ran none of these steps: the step that pays has to be a call of its own, so that Tako can compare the total on the page right before it. The purchase is still confirmed. Send the other steps first, look at the total, then send that step alone.";

export const ONE_PURCHASE_A_CALL = "Tako ran none of these steps: more than one of them could finish a purchase, and Tako confirms one purchase at a time. Send the steps before the first of them as one call, then that step as a call of its own.";

interface Pass {
  until: number;
  total: string;
  mayTryOnce: boolean;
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

  /** One purchase was confirmed in this conversation: its first buying step goes ahead, once, whether in an app, on its computer or in its browser. */
  grant(threadId: string, total: string, { mayTryOnce = false }: { mayTryOnce?: boolean } = {}): void {
    this.#passes.set(threadId, { until: Date.now() + PURCHASE_PASS_MS, total, mayTryOnce });
  }

  confirmed(threadId: string): Pick<Pass, "total" | "mayTryOnce"> | undefined {
    const pass = this.#passes.get(threadId);
    return pass && pass.until > Date.now() ? pass : undefined;
  }

  withdraw(threadId: string): void {
    this.#passes.delete(threadId);
  }

  spend(threadId: string): boolean {
    const pass = this.#passes.get(threadId);
    if (!pass) return false;
    this.#passes.delete(threadId);
    if (pass.until <= Date.now()) return false;
    this.#using.set(threadId, pass);
    return true;
  }

  /** Security: with nobody watching, a step that failed may still have bought, so its pass comes back only when it surely did nothing. */
  stepEnded(threadId: string, worked: boolean, surelyDidNothing = false): void {
    const using = this.#using.get(threadId);
    this.#using.delete(threadId);
    if (using && !worked && (surelyDidNothing || !using.mayTryOnce)) this.#passes.set(threadId, using);
  }

  async askBeyondYes<Step extends PurchaseStep>(threadId: string, step: Step, ask: (step: Step) => Promise<string | null>): Promise<string | null> {
    const confirmed = step.kind === "buy" && this.spend(threadId), { besidesBuying } = step;
    if (confirmed && !besidesBuying) return null;
    const refusal = await ask(confirmed ? { ...step, button: undefined, ...besidesBuying } : step);
    if (confirmed && refusal !== null) this.stepEnded(threadId, false, true);
    return refusal;
  }
}

/** One per server: confirm_purchase grants by the conversation. */
export const purchaseGate = new PurchaseGate();
