import { z } from "zod";

import { agentBrowserArguments } from "./agent-browser-args.ts";
import { useOfRole, type Control } from "./page-control.ts";
import { HIDDEN_VALUE, FOUND, NAMELESS, SCENE, THING, type AskPage, type Scene, type Thing } from "./page-things.ts";
import { finishTyping, NOT_TAKEN, wasTakenBack } from "./taken-tab.ts";
import type { PageAfter, PageBefore } from "./page-watch.ts";
import { LAST_STEP_DID_NOTHING, NOT_KNOWN, type StepOutcome } from "./step-answer.ts";

export const BROWSER_CONTROL_TOOL = "agent_browser_control";
export const WENT_AWAY = "it went away or changed just before this step, so nothing was done";

const TEXT = z.string();
const WAIT = z.number().int().min(0).max(1_000);
const WANTED = z.object({
  name: TEXT.optional(), kind: TEXT.optional(), near: TEXT.optional(), x: z.number().optional(), y: z.number().optional(),
  number: z.number().int().positive().optional(), page: z.number().optional(), beside: TEXT.optional(),
});
const PLACE = z.object({ x: z.number(), y: z.number() });
const DIALOG = { dialog: z.literal("accept").optional(), promptText: TEXT.optional() };
const STEP = z.discriminatedUnion("do", [
  z.object({ do: z.literal("scene") }),
  z.object({ do: z.literal("nameless") }),
  z.object({ do: z.literal("words"), selector: TEXT }),
  z.object({ do: z.literal("find"), wanted: WANTED, waitMs: WAIT, knownQuestion: TEXT.nullable() }),
  z.object({ do: z.literal("wait"), text: TEXT, waitMs: WAIT }),
  z.object({ do: z.literal("read"), near: TEXT.optional() }),
  z.object({ do: z.literal("open"), url: TEXT }),
  z.object({ do: z.literal("press"), at: THING.or(PLACE), ...DIALOG }),
  z.object({ do: z.literal("type"), at: THING.or(PLACE), text: TEXT }),
  z.object({ do: z.literal("choose"), at: THING, text: TEXT, ...DIALOG }),
  z.object({ do: z.literal("key"), key: TEXT, ...DIALOG }),
  z.object({ do: z.literal("scroll"), direction: z.enum(["up", "down"]) }),
]);
export type ControlStep = z.input<typeof STEP>;
export const isThing = (at: Thing | z.output<typeof PLACE>): at is Thing => "number" in at;

const ACTED = z.object({ isKnown: z.boolean(), said: TEXT.optional(), now: TEXT.optional() });
const ANSWER = z.object({
  scene: SCENE, found: z.object({ found: FOUND, question: TEXT.nullable(), isBusy: z.boolean() }), shows: z.object({ shows: z.boolean(), isBusy: z.boolean() }), read: z.object({ text: TEXT.nullable() }), nameless: NAMELESS, words: TEXT, acted: ACTED,
}).partial();
export type Acted = z.infer<typeof ACTED>;
export type ControlAnswer = z.infer<typeof ANSWER>;

export interface ToolCall { name: string; args: Record<string, unknown>; control?: Control }

const HISTORY: ReadonlySet<string> = new Set(["back", "forward", "reload"]);

function callOfStep(step: z.output<typeof STEP>): ToolCall {
  const dialog = "dialog" in step && step.dialog ? { dialog: step.dialog, ...(step.promptText === undefined ? {} : { promptText: step.promptText }) } : {};
  const at = "at" in step ? step.at : null, thing = at && isThing(at) ? at : null;
  const control = thing ? { control: { use: useOfRole(thing.kind), name: thing.name, pageLanguage: thing.language } } : {};
  const spot = at ? { x: at.x, y: at.y } : {}, label = thing ? thing.name || thing.beside : "", row = thing?.twins && thing.name ? { near: thing.beside } : {};
  switch (step.do) {
    case "press": return { name: "agent_browser_click", args: { ...(label ? { text: label } : {}), ...row, ...spot, ...dialog }, ...control };
    case "type": return { name: "agent_browser_fill", args: { ...(label ? { selector: label } : {}), ...row, ...spot, text: step.text }, ...control };
    case "choose": return { name: "agent_browser_select", args: { selector: label, ...row, ...spot, values: [step.text], ...dialog }, ...control };
    case "key": return { name: "agent_browser_press", args: agentBrowserArguments("agent_browser_press", { key: step.key, ...dialog }) };
    case "open": return HISTORY.has(step.url) ? { name: `agent_browser_${step.url}`, args: {} } : { name: "agent_browser_open", args: { url: step.url } };
    case "scroll": return { name: "agent_browser_scroll", args: { direction: step.direction, amount: 700 } };
    default: return { name: "agent_browser_read", args: {} };
  }
}

export function knownCall(name: string, args: Record<string, unknown>): ToolCall {
  const step = name === BROWSER_CONTROL_TOOL ? STEP.safeParse(args).data : undefined;
  return step ? callOfStep(step) : { name, args };
}

export const looksOnly = (args: Record<string, unknown>): boolean => ["scene", "nameless", "words", "find", "wait", "read"].includes(String(args.do));

const MARK = "tako-control";
export function controlAnswer(result: { content?: Array<{ type: string; text?: string }> }): { answer: ControlAnswer | null; notes: string[] } {
  let answer: ControlAnswer | null = null;
  const notes: string[] = [];
  for (const { text } of result.content ?? []) {
    if (text === undefined) continue;
    if (!answer && text.startsWith(`{"${MARK}":`)) answer = ANSWER.parse((JSON.parse(text) as Record<string, unknown>)[MARK]);
    else notes.push(text);
  }
  return { answer, notes };
}

export interface ControlBrowser {
  page: AskPage;
  evaluate(script: string): Promise<unknown>;
  command(command: Record<string, unknown>): Promise<void>;
  wordsOf(selector: string): Promise<string>;
  tool(name: string, args: Record<string, unknown>): Promise<{ isError?: boolean; text: string }>;
  before(): Promise<PageBefore | null>;
  after(tool: string): Promise<StepOutcome>;
  isBusy(): Promise<boolean>;
  stopped(): boolean;
}

const POLL_MS = 25, PRESS_TRIES = 4, AFTER_SCROLL_MS = 40;
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
class Refused extends Error {}

async function until<T>(ask: () => Promise<T>, isEnough: (answer: T) => boolean, waitMs: number, browser: ControlBrowser): Promise<T> {
  const end = Date.now() + waitMs;
  for (;;) {
    const began = Date.now(), answer = await ask();
    if (isEnough(answer) || Date.now() >= end || browser.stopped()) return answer;
    await pause(Math.max(POLL_MS, Date.now() - began));
  }
}

const moveTo = (browser: ControlBrowser, { x, y }: z.output<typeof PLACE>) => browser.command({ action: "input_mouse", type: "mouseMoved", x, y });
async function click(browser: ControlBrowser, { x, y }: z.output<typeof PLACE>): Promise<void> {
  for (const type of ["mousePressed", "mouseReleased"]) await browser.command({ action: "input_mouse", type, x, y, button: "left", clickCount: 1 });
}
async function pressPlace(browser: ControlBrowser, at: z.output<typeof PLACE>): Promise<void> {
  await moveTo(browser, at);
  await click(browser, at);
}

async function aim(browser: ControlBrowser, at: Thing) {
  for (;;) {
    const spot = await browser.page("aim", at);
    if (!spot || !("hasScrolled" in spot)) return spot;
    await pause(AFTER_SCROLL_MS);
  }
}

async function press(browser: ControlBrowser, at: Thing): Promise<void> {
  let inTheWay = "";
  for (let tries = 0; tries < PRESS_TRIES; tries++) {
    if (tries) await pause(100);
    const spot = await aim(browser, at);
    if (!spot) throw new Refused(WENT_AWAY);
    if ("refused" in spot) throw new Refused(spot.refused);
    if ("covered" in spot) { inTheWay = spot.covered; continue; }
    await moveTo(browser, spot);
    const moved = await browser.page("inTheWay", spot);
    if ("gone" in moved) throw new Refused(WENT_AWAY);
    if (moved.missed !== null) { inTheWay = moved.missed; continue; }
    await click(browser, spot);
    const { missed } = await browser.page("landed");
    if (missed === null) return;
    inTheWay = missed;
  }
  throw new Refused(`not pressed, ${JSON.stringify(inTheWay)} lies over it`);
}

async function putIn(browser: ControlBrowser, text: string): Promise<void> {
  if (text) await browser.command({ action: "keyboard", subaction: "insertText", text });
  else await browser.command({ action: "press", key: "Delete" });
}

async function type(browser: ControlBrowser, at: Thing | z.output<typeof PLACE>, text: string): Promise<string | undefined> {
  try { return await typeWithCursor(browser, at, text); }
  catch (error) {
    if (!wasTakenBack(String(error))) throw error;
    const is = await finishTyping(text, true, browser.evaluate);
    if (is === "gone") throw error;
    if (is === "other") throw new Refused(NOT_TAKEN);
    return undefined;
  }
}

async function typeWithCursor(browser: ControlBrowser, at: Thing | z.output<typeof PLACE>, text: string): Promise<string | undefined> {
  if (!isThing(at)) {
    if (!await browser.page("takesTextAt", at)) throw new Refused("nothing can be typed at that place");
    await pressPlace(browser, at);
    await browser.command({ action: "press", key: "Control+a" });
    await putIn(browser, text);
    return undefined;
  }
  const said = await browser.page("enter", at, text);
  if (!said) throw new Refused(WENT_AWAY);
  if ("refused" in said) throw new Refused(said.refused);
  if (!said.set) {
    await putIn(browser, text);
    const { missed } = await browser.page("landed");
    if (missed !== null) throw new Refused(`not typed, the cursor jumped to ${JSON.stringify(missed)}`);
  }
  return text && said.isSecret ? HIDDEN_VALUE : await browser.page("valueOf", at) ?? undefined;
}

const isKnown = (before: PageBefore | null, { after }: StepOutcome) => Boolean(before && after && (after.answered || after.page !== before.page || after.url !== before.url || changed(after)));
const changed = ({ byStep }: PageAfter) => Object.values(byStep).some((list) => list.length > 0);

async function act(browser: ControlBrowser, tool: string, run: () => Promise<string | undefined>, isSureWithoutChange: boolean): Promise<Acted> {
  const before = await browser.before(), now = await run(), outcome = await browser.after(tool), known = isSureWithoutChange || isKnown(before, outcome);
  const said = [known ? "" : `no change was seen after it, ${NOT_KNOWN}`, before?.isAsBeforeLastStep ? LAST_STEP_DID_NOTHING : ""].filter(Boolean).join(" ");
  return { isKnown: known, ...(said ? { said } : {}), ...(now === undefined ? {} : { now }) };
}

export const NO_PAGE: Scene = { address: "about:blank", title: "", page: 0, question: null, lines: [], things: [], leftOut: 0, isThin: false };
export const isNewQuestion = (question: string | null, known: string | null): boolean => question !== null && question.replace(/\d+/gu, "#") !== known?.replace(/\d+/gu, "#");

const enough = (found: z.infer<typeof FOUND>) => found.is === "thing" ? !found.off : found.is !== "missing";

async function run(step: z.output<typeof STEP>, browser: ControlBrowser): Promise<ControlAnswer> {
  const { name: tool, args } = callOfStep(step);
  switch (step.do) {
    case "scene": return { scene: await browser.page("scene") };
    case "nameless": return { nameless: await browser.page("nameless") };
    case "words": return { words: await browser.wordsOf(step.selector) };
    case "find": {
      const look = async () => ({ found: await browser.page("find", step.wanted), question: await browser.page("question") });
      const seen = await until(look, ({ found, question }) => enough(found) || isNewQuestion(question, step.knownQuestion), step.waitMs, browser);
      return { found: { ...seen, isBusy: await browser.isBusy() } };
    }
    case "wait": return { shows: { shows: await until(() => browser.page("shows", step.text), Boolean, step.waitMs, browser), isBusy: await browser.isBusy() } };
    case "read": return { read: { text: await browser.page("readNear", step.near ?? null) } };
    case "open": {
      const { isError, text } = await browser.tool(tool, args);
      if (isError) throw new Refused(text);
      return { acted: { isKnown: true } };
    }
    case "press": {
      const { at } = step;
      return { acted: await act(browser, tool, async () => { await (isThing(at) ? press(browser, at) : pressPlace(browser, at)); return undefined; }, false) };
    }
    case "type": return { acted: await act(browser, tool, () => type(browser, step.at, step.text), true) };
    case "choose": return { acted: await act(browser, tool, async () => {
      const said = await browser.page("choose", step.at, step.text);
      if (!said) throw new Refused(WENT_AWAY);
      if ("refused" in said) throw new Refused(said.refused);
      return undefined;
    }, true) };
    case "key": return { acted: await act(browser, tool, async () => { await browser.command({ action: "press", key: args.key }); return undefined; }, false) };
    case "scroll": return { acted: await act(browser, tool, async () => { await browser.command({ action: "scroll", ...args }); return undefined; }, true) };
  }
}

export const controlResult = (answer: ControlAnswer) => ({ content: [{ type: "text" as const, text: JSON.stringify({ [MARK]: answer }) }] });

export async function runControlStep(args: unknown, browser: ControlBrowser): Promise<{ isError?: true; content: Array<{ type: "text"; text: string }> }> {
  const step = STEP.safeParse(args);
  if (!step.success) return { isError: true, content: [{ type: "text", text: `The browser got a step it cannot use (${step.error.issues[0]?.message ?? "unknown"}).` }] };
  try {
    return controlResult(await run(step.data, browser));
  } catch (error) {
    if (!(error instanceof Refused)) throw error;
    return { isError: true, content: [{ type: "text", text: error.message }] };
  }
}
