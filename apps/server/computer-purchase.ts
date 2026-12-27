// Security: a bot driving a computer may not take a purchase's last step until the person tapped "Confirm purchase".
// What agent-desktop last read in a conversation (window titles, page addresses, the name behind each ref) says whether a
// click or an Enter would finish a purchase. A click by point, or on a ref nobody read, cannot be named, so on a checkout
// or payment page it counts as that step, also when only the bot's browser tools know that such a page is open.
import { CHECKOUT_PAGE, finishesPurchase } from "../../packages/shared/purchase.ts";
import { programTool } from "./computers/device-control/desktop-tools.ts";
import { PURCHASE_PASS_MS } from "./purchase-gate.ts";

export const COMPUTER_PURCHASE_REFUSAL = "Tako did not do this: the screen or your browser is at the last step of a purchase or payment, which needs the person's confirmation first. Call confirm_purchase with the order summary on screen (items and quantities, total with shipping, masked payment method, delivery address, expected delivery). It shows the person a card and waits for their tap; once they confirm, take this step again. If they cancel, do not buy. If this step has nothing to do with it, open another page in that browser tab first.";

type Args = Record<string, unknown>;

const PRESSES = new Set(["click", "double-click", "triple-click", "mouse-click", "select", "toggle", "check"].map(programTool));
const ADDRESS = /^(?:https?:\/\/)?[\w-]+(?:\.[\w-]+)+(?::\d+)?(?:[/?#]\S*)?$/u;
const ENTER = /(?:^|\+)(?:enter|return|kp_enter)$/iu;
const KEPT_READS = 8;

class ScreenRead {
  #page = "";
  readonly #names = new Map<string, Map<string, string>>();

  see(answer: unknown): void {
    const page: string[] = [];
    let lastStep = false;
    const read = (value: unknown): void => {
      if (Array.isArray(value)) return value.forEach(read);
      if (!value || typeof value !== "object") return;
      const { ref_id: ref, name, value: held, title, url, is_focused: focused, ...rest } = value as Args;
      if (typeof ref === "string" && typeof name === "string") {
        this.#remember(ref, name);
        lastStep ||= finishesPurchase(name, "");
      }
      if (typeof title === "string" && focused !== false) page.push(title);
      for (const address of [url, held]) if (typeof address === "string" && ADDRESS.test(address)) page.push(address);
      Object.values(rest).forEach(read);
    };
    read(answer);
    if (lastStep) page.push("checkout");
    if (page.length) this.#page = page.join(" ");
  }

  #remember(ref: string, name: string): void {
    const [read] = ref.split(":") as [string];
    const names = this.#names.get(read) ?? new Map<string, string>();
    this.#names.set(read, names.set(ref, name));
    if (this.#names.size > KEPT_READS) this.#names.delete(this.#names.keys().next().value!);
  }

  #nameOf(ref: unknown): string | undefined {
    return typeof ref === "string" ? this.#names.get(ref.split(":")[0]!)?.get(ref) : undefined;
  }

  pressing({ ref_id: ref }: Args): { page: string; button?: string } {
    const button = this.#nameOf(ref)?.trim();
    return { page: this.#page, ...(button ? { button } : {}) };
  }

  finishesPurchase({ command, ...args }: Args, page = this.#page): boolean {
    const checkout = CHECKOUT_PAGE.test(page);
    const does = programTool(String(command));
    if (does === programTool("press")) return checkout && ENTER.test(String(args.combo));
    if (does === programTool("type")) return checkout && /[\r\n]$/u.test(String(args.text));
    if (!PRESSES.has(does)) return false;
    const name = this.#nameOf(args.ref_id);
    return name === undefined ? checkout : finishesPurchase(name, page);
  }
}

function partsOf(answer: { content: readonly { type: string }[] }): unknown[] {
  return answer.content.flatMap((part) => {
    if (part.type !== "text") return [];
    try { return [JSON.parse((part as { text?: string }).text ?? "")]; } catch { return []; }
  });
}

/** Clicks on a screen cannot be told apart as surely as a page's controls, so a confirmation holds for its whole window
 * rather than one step. */
export function createComputerPurchases(now: () => number = Date.now) {
  const confirmedUntil = new Map<string, number>();
  const screens = new Map<string, ScreenRead>();
  const screenOf = (threadId: string) => {
    const screen = screens.get(threadId) ?? new ScreenRead();
    screens.set(threadId, screen);
    return screen;
  };
  return {
    confirm(threadId: string): void {
      confirmedUntil.set(threadId, now() + PURCHASE_PASS_MS);
    },
    seen(threadId: string, answer: { content: readonly { type: string }[] }): void {
      screenOf(threadId).see(partsOf(answer));
    },
    finishesConfirmed: (threadId: string, args: Args): boolean => (confirmedUntil.get(threadId) ?? 0) > now() && screenOf(threadId).finishesPurchase(args),
    pressing: (threadId: string, args: Args): { page: string; button?: string } => screenOf(threadId).pressing(args),
    async refusal(threadId: string, args: Args, refusalInBrowser: () => Promise<string | null>): Promise<string | null> {
      if ((confirmedUntil.get(threadId) ?? 0) > now()) return null;
      const screen = screenOf(threadId);
      if (screen.finishesPurchase(args)) return COMPUTER_PURCHASE_REFUSAL;
      return screen.finishesPurchase(args, "checkout") ? refusalInBrowser() : null;
    },
  };
}

export const computerPurchases = createComputerPurchases();
