const PURCHASE_PASS_MS = 10 * 60_000;

export const PURCHASE_REFUSAL = "Tako did not click this: it looks like the last step of a purchase, which has to be confirmed first. Call confirm_purchase with the order summary you can see on this page (items and quantities, total with shipping, masked payment method, delivery address, expected delivery). It confirms at once when the person already allowed this purchase, else it shows them a card and waits for their tap; once it is confirmed, take this step again. If they cancel, do not buy.";

export const COMPUTER_PURCHASE_REFUSAL = "Tako did not do this: the screen or your browser is at the last step of a purchase or payment, which has to be confirmed first. Call confirm_purchase with the order summary on screen (items and quantities, total with shipping, masked payment method, delivery address, expected delivery). It confirms at once when the person already allowed this purchase, else it shows them a card and waits for their tap; once it is confirmed, take this step again. If they cancel, do not buy. If this step has nothing to do with it, open another page in that browser tab first.";

export const totalNotOnPage = (total: string): string => `Tako did not click this: it can't find the total you gave, ${total}, on the page. Do not pay. Leave it prepared, and ask the person in your message, with the total you see now.`;

export const anotherTotal = (total: string): string => `Tako did not click this: the page shows another total than ${total}, the one that was confirmed. Nothing was paid, and that confirmation is used up. Read what the page charges now. Tell the person in one sentence that nothing was paid yet and that the total is now another one, then call confirm_purchase again with that total. Once it is confirmed, take this step again. If they cancel, do not buy.`;

export const PAY_ALONE_IN_A_LIST = "Tako did not take this step: the step that pays has to be a call of its own, not one of several steps or part of a script, so that Tako can compare the total on the page right before it. The purchase is still confirmed. Look at the total, then send that step alone.";

export const PAY_ALONE = "Tako ran none of these steps: the step that pays has to be a call of its own, so that Tako can compare the total on the page right before it. The purchase is still confirmed. Send the other steps first, look at the total, then send that step alone.";

export const ONE_PURCHASE_A_CALL = "Tako ran none of these steps: more than one of them could finish a purchase, and Tako confirms one purchase at a time. Send the steps before the first of them as one call, then that step as a call of its own.";

export const MAY_HAVE_PAID = "This was the step that pays, and Tako can't tell whether it went through: the payment may have been made. That confirmation is used up. Look first, on the shop's order page or for its mail. Pay again only when you see that nothing was paid, after a new confirm_purchase; if you can't tell, ask the person.";

interface Pass {
  threadId: string;
  until: number;
  total: string;
  mayTryOnce: boolean;
}

export type Payment = Readonly<Pass>;
export type PaymentEnd = "paid" | "did-nothing" | "unknown";

interface PurchaseStep {
  kind: string;
  button?: string;
  besidesBuying?: { kind: string; button?: string };
}

export class PurchaseGate {
  readonly #passes = new Map<string, Pass>();
  readonly #mayHavePaid = new Set<string>();

  /** One purchase was confirmed in this conversation: its first buying step goes ahead, once, whether in an app, on its computer or in its browser. */
  grant(threadId: string, total: string, { mayTryOnce = false }: { mayTryOnce?: boolean } = {}): void {
    this.#passes.set(threadId, { threadId, until: Date.now() + PURCHASE_PASS_MS, total, mayTryOnce });
  }

  confirmed(threadId: string): Pick<Pass, "total" | "mayTryOnce"> | undefined {
    const pass = this.#passes.get(threadId);
    return pass && pass.until > Date.now() ? pass : undefined;
  }

  withdraw(threadId: string): void {
    this.#passes.delete(threadId);
  }

  spend(threadId: string): Payment | undefined {
    const pass = this.#passes.get(threadId);
    this.#passes.delete(threadId);
    return pass && pass.until > Date.now() ? pass : undefined;
  }

  ended(payment: Payment, end: PaymentEnd): void {
    const { threadId, mayTryOnce } = payment;
    if (end === "did-nothing" && !this.#passes.has(threadId)) this.#passes.set(threadId, payment);
    if (end === "unknown" && !mayTryOnce) this.#mayHavePaid.add(threadId);
  }

  mayHavePaid(threadId: string): boolean {
    return this.#mayHavePaid.has(threadId);
  }

  personConfirmed(threadId: string): void {
    this.#mayHavePaid.delete(threadId);
  }

  async askBeyondYes<Step extends PurchaseStep>(threadId: string, step: Step, ask: (step: Step) => Promise<string | null>): Promise<{ refusal: string } | { payment?: Payment }> {
    const payment = step.kind === "buy" ? this.spend(threadId) : undefined, { besidesBuying } = step;
    if (payment && !besidesBuying) return { payment };
    const refusal = await ask(payment ? { ...step, button: undefined, ...besidesBuying } : step);
    if (refusal === null) return { payment };
    if (payment) this.ended(payment, "did-nothing");
    return { refusal };
  }
}

/** One per server: confirm_purchase grants by the conversation. */
export const purchaseGate = new PurchaseGate();
