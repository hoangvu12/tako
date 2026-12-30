import type { ActionKind } from "../../../packages/shared/action-kinds.ts";
import { BETWEEN_LINES } from "../../../packages/shared/amount.ts";
import { buttonCommits, commitsByName, linkCommits, readableName } from "../../../packages/shared/commit-words.ts";
import { BROWSER_TOOL_KINDS } from "../../../packages/shared/kinds-of.ts";
import { CHECKOUT_PAGE, finishesPurchase, linkFinishesPurchase, namesPurchase } from "../../../packages/shared/purchase.ts";
import { agentBrowserArguments } from "./agent-browser-args.ts";
import { stepAction } from "./agent-browser-batch.ts";
import type { BatchStepOf } from "./batch.ts";
import { asToolResult } from "../browser-runtime-results.ts";
import { BROWSER_CONTROL_TOOL, controlAnswer, type ControlStep } from "./control-step.ts";
import { controlIn, controlScript, controlsIn, targetOf, UNREAD, type Control, type ControlPlace } from "./page-control.ts";
import { onlyReads } from "./reading-script.ts";
import { isEnter, isOneCharacter, keyCommits } from "../permissions/keys.ts";
import { withoutTypedSecrets } from "../permissions/typed-passwords.ts";
import { TypedWords } from "../permissions/typed-words.ts";
import { NEW_CONTROLS } from "./step-answer.ts";

type Args = Record<string, unknown>;
interface Page { address: string; controls: ReadonlyMap<string, Control> }
interface Call { name: string; args: Args; given: Args; control?: Control | null }

export type StepKind = Extract<ActionKind, "look" | "browser-look" | "browser-move" | "browser-commit" | "buy">;
interface Sorted { kind: StepKind; button?: string }
export interface BrowserStep extends Sorted { page: string; typed: Record<string, string>; shown: Args; besidesBuying?: Sorted; purchases: number }
export type CallBrowserTool = (tool: string, args: Args) => Promise<unknown>;

const PAGE_LINE = /\b(?:https?:\/\/[^\s"'<>]+)/u;
const TITLE_LINE = /^Page t\d+: "((?:[^"\\]|\\.)*)"/mu;
const UNREAD_CHECKOUT = "/checkout";
const WEB_ADDRESS = /^\s*(?:https?:\/\/|about:blank\s*$|(?:localhost|\[[\da-f:]+\]|[^\s:/?#]+\.[^\s:/?#]+)(?::\d+)?(?:[/?#]|\s*$))/iu;
const PRESSES_IN_A_SCRIPT = /click|submit|dispatchEvent/iu;
const GOES_TO_ANOTHER_PAGE: ReadonlySet<string> = new Set(["open", "back", "forward", "reload", "tab_new", "tab_switch", "tab_close"].map((name) => `agent_browser_${name}`));
const WRITES: ReadonlySet<string> = new Set(["agent_browser_fill", "agent_browser_type", "agent_browser_select"]);
const mayChangeThePage = ({ name }: Call) => GOES_TO_ANOTHER_PAGE.has(name) || name === "agent_browser_click" || name === "agent_browser_press";

const record = (value: unknown): Args => (value && typeof value === "object" && !Array.isArray(value) ? value as Args : {});

function resultTexts(result: unknown): string[] {
  const content = record(result).content;
  return Array.isArray(content) ? content.map((part) => String(record(part).text ?? "")) : [];
}
const resultText = (result: unknown) => resultTexts(result).join("\n");

const pageAfter = (seen: string, address: string | undefined, title = "") => !address || seen.startsWith(`${address} `) && !title ? seen : `${address} ${title}`;

const selectorAsWords = (selector: unknown) => String(selector ?? "").replace(/([a-z])([A-Z])/gu, "$1 $2").replace(/[#.\-_[\]=>:"']+/gu, " ");

function callsOf(name: string, args: Args): Call[] {
  if (name !== "agent_browser_batch") return [{ name, given: args, args: agentBrowserArguments(name, args) }];
  return (Array.isArray(args.steps) ? args.steps as unknown[] : []).map((step) => {
    const { do: action, ...given } = record(stepAction(step));
    const tool = `agent_browser_${String(action)}`;
    return { name: tool, given, args: agentBrowserArguments(tool, given) };
  });
}

function knownControl({ name, args }: Call, controls: ReadonlyMap<string, Control>): Control | null {
  const target = targetOf(name === "agent_browser_click" ? args : { selector: args.selector });
  return target && "ref" in target ? controls.get(target.ref) ?? null : null;
}

function fieldIn({ selector }: Args, controls: ReadonlyMap<string, Control>): string | undefined {
  const target = targetOf({ selector });
  if (!target) return undefined;
  return "ref" in target ? controls.get(target.ref)?.name || undefined : target.words ?? selectorAsWords(selector);
}

const byPoint = ({ args }: Call) => { const target = targetOf(args); return target !== null && "place" in target && "x" in target.place; };

const answersDialog = ({ name, args }: Call) => name === "agent_browser_dialog" ? args.accept !== false : args.dialog === "accept";

const lastPartAsWords = (selector: unknown) => selectorAsWords(String(selector ?? "").trim().split(/[\s>]+/u).at(-1));

function wordsGiven(args: Args): string | undefined {
  const target = targetOf(args);
  return target && "place" in target ? target.words : undefined;
}

function sortClick(call: Call, page: Page): Sorted {
  const control = call.control ?? knownControl(call, page.controls);
  const { use = "presses", name = "", pageLanguage } = control ?? {}, given = wordsGiven(call.args), label = name || given, button = label ? { button: label } : {};
  if (use === "types") return { kind: "browser-move" };
  const buys = use === "opens" ? linkFinishesPurchase(name, page.address) : use !== "ticks" && finishesPurchase(name, page.address);
  const unnamedAtCheckout = !name && use !== "ticks" && (!control || control === UNREAD || byPoint(call) || call.args.dialog === "accept") && CHECKOUT_PAGE.test(page.address);
  if (buys || unnamedAtCheckout || finishesPurchase(given ?? selectorAsWords(call.args.selector), page.address)) return { kind: "buy", ...button };
  const words = given ?? lastPartAsWords(call.args.selector);
  const commits = {
    opens: () => !name || linkCommits(name),
    ticks: () => commitsByName(name) || commitsByName(words),
    presses: () => !name || buttonCommits(name, pageLanguage) || commitsByName(words),
  }[use]();
  return { kind: commits ? "browser-commit" : "browser-move", ...button };
}

function sortTick(call: Call, page: Page): Sorted {
  const { name = "" } = call.control ?? knownControl(call, page.controls) ?? {};
  const chosen = Array.isArray(call.args.values) ? call.args.values.join(", ") : "", words = wordsGiven({ selector: call.args.selector }) ?? lastPartAsWords(call.args.selector);
  return { kind: [name, chosen, words].some(commitsByName) ? "browser-commit" : "browser-move", button: [name || words.trim(), chosen].filter(Boolean).join(": ") };
}

function sortScript(args: Args, page: Page): Sorted {
  const script = String([args.script, args.expression, args.code, args.js, args.function].find((one) => typeof one === "string") ?? "");
  if (onlyReads(script)) return { kind: "browser-move" };
  const presses = PRESSES_IN_A_SCRIPT.test(script) && (CHECKOUT_PAGE.test(page.address) || finishesPurchase(selectorAsWords(script), page.address));
  return { kind: presses ? "buy" : "browser-commit" };
}

function sortWithoutDialog(call: Call, page: Page, alone: boolean): Sorted {
  const { name, args } = call;
  const enter = (): Sorted => ({ kind: alone && CHECKOUT_PAGE.test(page.address) ? "buy" : "browser-commit", button: "Enter" });
  switch (name) {
    case "agent_browser_click": return sortClick(call, page);
    case "agent_browser_press": {
      const key = String(args.key), typed = isOneCharacter(key) && call.control?.use === "types";
      return isEnter(key) ? enter() : { kind: !typed && keyCommits(key) ? "browser-commit" : "browser-move", button: key };
    }
    case "agent_browser_fill": return args.submit === true ? enter() : { kind: "browser-move" };
    case "agent_browser_type": return /[\r\n]$/u.test(String(args.text)) ? enter() : { kind: "browser-move" };
    case "agent_browser_select":
    case "agent_browser_check":
    case "agent_browser_uncheck": return sortTick(call, page);
    case "agent_browser_eval": return sortScript(call.given, page);
    case "agent_browser_dialog": return { kind: "browser-move" };
    default: {
      const kind = Object.hasOwn(BROWSER_TOOL_KINDS, name) ? BROWSER_TOOL_KINDS[name] as StepKind : "browser-commit";
      return { kind: kind === "browser-look" && args.url !== undefined && !WEB_ADDRESS.test(String(args.url)) ? "browser-move" : kind };
    }
  }
}

function sortCall(call: Call, page: Page, alone: boolean): Sorted {
  const sorted = sortWithoutDialog(call, page, alone);
  if (!answersDialog(call)) return sorted;
  const finishes = sorted.kind === "buy" || call.name === "agent_browser_dialog" && CHECKOUT_PAGE.test(page.address);
  return { kind: finishes ? "buy" : "browser-commit", button: sorted.button ? `${sorted.button}, OK` : "OK" };
}

export function couldFinishPurchaseOnUnreadCheckout(step: BatchStepOf): boolean {
  const [call] = callsOf("agent_browser_batch", { steps: [step] }) as [Call];
  return sortCall(call, { address: UNREAD_CHECKOUT, controls: new Map() }, true).kind === "buy";
}

/** Security: with nobody watching, a press on a checkout page whose name says nothing known is still judged, and a pay button counts as one on any page. */
function sortedWithNobodyWatching(step: BrowserStep): BrowserStep {
  const { kind, button = "", page } = step;
  if (kind === "browser-commit" && namesPurchase(button)) return { ...step, kind: "buy", purchases: 1 };
  return kind === "browser-move" && button && CHECKOUT_PAGE.test(page) ? { ...step, kind: "browser-commit" } : step;
}

const LINES_WITH_NUMBERS = String.raw`document.body.innerText.split(/[\n\t]/).map((line) => line.replace(/\s+/g, " ").trim()).filter(Boolean).filter((_, index, lines) => /\d/.test(lines.slice(index, index + 4).join())).join("${BETWEEN_LINES}")`;

export class BrowserPages {
  readonly #pages = new Map<string, Page>();
  readonly #typed = new Map<string, TypedWords>();

  observe(session: string, result: unknown): void {
    const text = resultText(result);
    const page = this.#page(session);
    const controls = new Map(resultTexts(result).flatMap((part) => [...controlsIn(part)]));
    this.#pages.set(session, {
      address: pageAfter(page.address, PAGE_LINE.exec(text)?.[0], TITLE_LINE.exec(text)?.[1]),
      controls: text.includes(NEW_CONTROLS) ? new Map([...page.controls, ...controls]) : controls.size ? controls : page.controls,
    });
  }

  seeTabs(session: string, shownOrPending: string[]): void {
    const { address: seen, controls } = this.#page(session);
    const pages = shownOrPending.map((address) => pageAfter(seen, PAGE_LINE.exec(address)?.[0]));
    this.#pages.set(session, { address: pages.find((page) => CHECKOUT_PAGE.test(page)) ?? pages[0] ?? seen, controls });
  }

  hasObserved(session: string): boolean {
    return this.#pages.has(session);
  }

  atCheckout(session: string): boolean {
    return CHECKOUT_PAGE.test(this.#page(session).address);
  }

  async sort(session: string, name: string, args: unknown, callBrowserTool: CallBrowserTool, control?: Control, nobodyWatches = false): Promise<BrowserStep> {
    const asked = control ? [{ name, args: record(args), given: record(args), control }] : callsOf(name, record(args)), { controls } = this.#page(session);
    const shown = withoutTypedSecrets(name, record(args), (_tool, given) => fieldIn(given, controls));
    this.#keepTyped(session, asked);
    if (asked.some(answersDialog)) {
      const step = { ...this.#strongest(session, asked), shown };
      return nobodyWatches ? sortedWithNobodyWatching(step) : step;
    }
    const calls = await withControlsFromThePage(asked, controls, callBrowserTool);
    const sorted = { ...this.#strongest(session, calls), shown };
    if (sorted.kind !== "browser-commit" && sorted.kind !== "buy" && !(nobodyWatches && sorted.button)) return sorted;
    this.observe(session, await callBrowserTool("agent_browser_get_url", {}).catch(() => null));
    const step = { ...this.#strongest(session, calls), shown };
    return nobodyWatches ? sortedWithNobodyWatching(step) : step;
  }

  #strongest(session: string, calls: Call[]): Omit<BrowserStep, "shown"> {
    const page = this.#page(session);
    const sorted = calls.map((call) => sortCall(call, page, calls.length === 1));
    const kind = (["buy", "browser-commit", "browser-move", "browser-look"] as const).find((one) => sorted.some((step) => step.kind === one)) ?? "look";
    const together = (as: StepKind, steps: Sorted[]): Sorted => {
      const button = steps.flatMap((step) => step.button ?? []).join(", ");
      return { kind: as, ...(button ? { button } : {}) };
    };
    const besidesPayButton = kind === "buy" ? sorted.filter((step) => step.kind === "browser-commit" || step.kind === "buy" && !namesPurchase(step.button ?? "")) : [];
    return { ...together(kind, sorted.filter((step) => step.kind === kind)), page: page.address.trim(), typed: this.#typed.get(session)?.all() ?? {}, purchases: sorted.filter((step) => step.kind === "buy").length, ...(besidesPayButton.length ? { besidesBuying: together("browser-commit", besidesPayButton) } : {}) };
  }

  #keepTyped(session: string, calls: Call[]): void {
    const typed = this.#typed.get(session) ?? new TypedWords(), { controls } = this.#page(session);
    this.#typed.set(session, typed);
    for (const call of calls) {
      if (GOES_TO_ANOTHER_PAGE.has(call.name)) typed.forget();
      const shown = withoutTypedSecrets(call.name, call.args, (_tool, given) => fieldIn(given, controls)), text = shown.text ?? shown.values;
      if (WRITES.has(call.name) && text !== undefined) typed.typed(knownControl(call, controls)?.name || String(call.args.selector), text);
    }
  }

  async linesWithNumbers(callBrowserTool: CallBrowserTool): Promise<string> {
    return resultText(await callBrowserTool("agent_browser_eval", { script: LINES_WITH_NUMBERS, timeoutMs: 3_000 }).catch(() => null));
  }

  #page(session: string): Page {
    return this.#pages.get(session) ?? { address: "", controls: new Map() };
  }
}

const READS_ITS_CONTROL: ReadonlySet<string> = new Set(["click", "check", "uncheck", "select"].map((name) => `agent_browser_${name}`));
const RENUMBERS_REFS: ReadonlySet<string> = new Set([...GOES_TO_ANOTHER_PAGE, "agent_browser_snapshot"]);

async function withControlsFromThePage(calls: Call[], controls: ReadonlyMap<string, Control>, callBrowserTool: CallBrowserTool): Promise<Call[]> {
  const controlAt = async (place: ControlPlace) =>
    controlIn(resultText(await callBrowserTool("agent_browser_eval", { script: controlScript(place), timeoutMs: 3_000 }).catch(() => null)));
  const nameNow = async (ref: string) =>
    readableName(controlAnswer(asToolResult(await callBrowserTool(BROWSER_CONTROL_TOOL, { do: "words", selector: `@${ref}` } satisfies ControlStep).catch(() => null))).answer?.words ?? "").slice(0, 200);
  const read: Call[] = [];
  let samePage = true, sameRefs = true;
  for (const call of calls) {
    if (call.control) { read.push(call); continue; }
    const target = READS_ITS_CONTROL.has(call.name) ? targetOf(call.name === "agent_browser_click" ? call.args : { selector: call.args.selector }) : null;
    const ref = target && "ref" in target ? target.ref : null, known = ref ? controls.get(ref) : null;
    let control: Control | null | undefined;
    if (ref && !sameRefs) control = UNREAD;
    else if (samePage && target && "place" in target) control = await controlAt(target.place);
    else if (ref && known?.use === "presses" && known.name && !buttonCommits(known.name)) control = {
      ...known, name: samePage ? await nameNow(ref) || known.name : known.name, pageLanguage: (await controlAt({ selector: "html" }))?.pageLanguage,
    };
    else if (calls.length === 1 && call.name === "agent_browser_press" && isOneCharacter(String(call.args.key))) control = await controlAt({ focused: true });
    read.push(control === undefined ? call : { ...call, control });
    samePage &&= !mayChangeThePage(call);
    sameRefs &&= !RENUMBERS_REFS.has(call.name);
  }
  return read;
}

export const browserPages = new BrowserPages();
