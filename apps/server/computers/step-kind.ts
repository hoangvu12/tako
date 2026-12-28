import type { ActionKind } from "../../../packages/shared/action-kinds.ts";
import { buttonCommits, commitsByName, linkCommits, readableName } from "../../../packages/shared/commit-words.ts";
import { COMPUTER_COMMAND_KINDS } from "../../../packages/shared/kinds-of.ts";
import { CHECKOUT_PAGE, finishesPurchase, linkFinishesPurchase, namesPurchase } from "../../../packages/shared/purchase.ts";
import { useOfRole, type Control } from "../browser/page-control.ts";
import { isEnter, keyCommits } from "../permissions/keys.ts";
import { namesASecret } from "../permissions/typed-passwords.ts";
import { TypedWords } from "../permissions/typed-words.ts";
import { mask } from "../redact.ts";
import { programTool } from "./device-control/desktop-tools.ts";

type Args = Record<string, unknown>;

export type ComputerStep = { kind: Extract<ActionKind, "computer-look" | "computer-move" | "computer-commit" | "buy">; window: string; button?: string; typed: Record<string, string>; shown: Args; besidesBuying?: { kind: "computer-commit"; button?: string } };

const KIND_OF_COMMAND = new Map(Object.entries(COMPUTER_COMMAND_KINDS).map(([command, kind]) => [programTool(command), kind as ComputerStep["kind"]]));
const PRESSES = new Set(["click", "double-click", "triple-click", "mouse-click", "select", "toggle", "check", "uncheck"].map(programTool));
const ADDRESS = /^(?:https?:\/\/)?[\w-]+(?:\.[\w-]+)+(?::\d+)?(?:[/?#]\S*)?$/u;
const KEPT_READS = 8;
const WRITES = new Set(["type", "set-value"].map(programTool));

class ScreenRead {
  #window = "";
  readonly #typed = new TypedWords();
  readonly #controls = new Map<string, Map<string, Control>>();

  see(answer: unknown): void {
    const seen: string[] = [];
    let lastStep = false;
    const read = (value: unknown): void => {
      if (Array.isArray(value)) return value.forEach(read);
      if (!value || typeof value !== "object") return;
      const { ref_id: ref, name, value: held, title, url, is_focused: focused, ...rest } = value as Args;
      if (typeof ref === "string") {
        const control = { use: useOfRole(String(rest.role ?? "")), name: typeof name === "string" ? readableName(name) : "" };
        this.#remember(ref, control);
        lastStep ||= control.use === "opens" ? linkFinishesPurchase(control.name, "") : finishesPurchase(control.name, "");
      }
      if (typeof title === "string" && focused !== false) seen.push(title);
      for (const address of [url, held]) if (typeof address === "string" && ADDRESS.test(address)) seen.push(address);
      Object.values(rest).forEach(read);
    };
    read(answer);
    if (lastStep) seen.push("checkout");
    if (seen.length) this.#window = seen.join(" ");
  }

  #remember(ref: string, control: Control): void {
    const [read] = ref.split(":") as [string];
    const controls = this.#controls.get(read) ?? new Map<string, Control>();
    this.#controls.set(read, controls.set(ref, control));
    if (this.#controls.size > KEPT_READS) this.#controls.delete(this.#controls.keys().next().value!);
  }

  #controlOf(ref: unknown): Control | undefined {
    return typeof ref === "string" ? this.#controls.get(ref.split(":")[0]!)?.get(ref) : undefined;
  }

  #withoutTypedSecrets(args: Args): Args {
    const secret = WRITES.has(programTool(String(args.command))) && namesASecret(this.#controlOf(args.ref_id)?.name ?? "");
    return secret ? Object.fromEntries(Object.entries(args).map(([name, one]) => [name, ["text", "value"].includes(name) ? mask(String(one)) : one])) : args;
  }

  keepTyped(args: Args): void {
    const { command, ref_id: ref, text, value } = this.#withoutTypedSecrets(args), written = text ?? value;
    if (WRITES.has(programTool(String(command))) && written !== undefined) this.#typed.typed(this.#controlOf(ref)?.name || String(ref), written);
  }

  sort({ command, ...args }: Args, window = this.#window): ComputerStep {
    const does = programTool(String(command));
    const checkout = CHECKOUT_PAGE.test(window);
    const step = (kind: ComputerStep["kind"], button?: string): ComputerStep => ({ kind, window, ...(button ? { button } : {}), typed: this.#typed.all(), shown: this.#withoutTypedSecrets({ command, ...args }) });
    if (does === programTool("press")) {
      const combo = String(args.combo);
      return step(isEnter(combo) && checkout ? "buy" : isEnter(combo) || keyCommits(combo) ? "computer-commit" : "computer-move", combo);
    }
    if (does === programTool("type") && /[\r\n]/u.test(String(args.text))) return step(checkout ? "buy" : "computer-commit", "Enter");
    if (does === programTool("notification-action")) return step(buttonCommits(String(args.action)) ? "computer-commit" : "computer-move", String(args.action));
    if (!PRESSES.has(does)) return step(KIND_OF_COMMAND.get(does) ?? "computer-commit");
    if (args.button === "right") return step("computer-move");
    const control = this.#controlOf(args.ref_id);
    if (!control?.name && !(control && ["types", "ticks"].includes(control.use))) return step(checkout ? "buy" : "computer-commit");
    const { use, name } = control!;
    if (use === "types") return step("computer-move", name);
    if (use === "ticks") return step(commitsByName(name) ? "computer-commit" : "computer-move", name);
    const buys = use === "opens" ? linkFinishesPurchase(name, window) : finishesPurchase(name, window);
    return step(buys ? "buy" : (use === "opens" ? linkCommits(name) : buttonCommits(name)) ? "computer-commit" : "computer-move", name);
  }
}

function partsOf(answer: { content: readonly { type: string }[] }): unknown[] {
  return answer.content.flatMap((part) => {
    if (part.type !== "text") return [];
    try { return [JSON.parse((part as { text?: string }).text ?? "")]; } catch { return []; }
  });
}

export function createComputerScreens() {
  const screens = new Map<string, ScreenRead>();
  const screenOf = (threadId: string) => {
    const screen = screens.get(threadId) ?? new ScreenRead();
    screens.set(threadId, screen);
    return screen;
  };
  return {
    seen(threadId: string, answer: { content: readonly { type: string }[] }): void {
      screenOf(threadId).see(partsOf(answer));
    },
    async sort(threadId: string, args: Args, atCheckoutInBrowser: () => Promise<boolean | { unread: string }>): Promise<ComputerStep | { unread: string }> {
      const screen = screenOf(threadId);
      screen.keepTyped(args);
      const step = screen.sort(args), besidesBuying = { kind: "computer-commit" as const, ...(step.button ? { button: step.button } : {}) };
      if (step.kind === "buy") return namesPurchase(step.button ?? "") ? step : { ...step, besidesBuying };
      if (screen.sort(args, "checkout").kind !== "buy") return step;
      const atCheckout = await atCheckoutInBrowser();
      if (typeof atCheckout === "object") return atCheckout;
      return atCheckout ? { ...step, kind: "buy", besidesBuying } : step;
    },
  };
}

export const computerScreens = createComputerScreens();
