import { z } from "zod";

import type { RelayCommand } from "../browser-runtime.ts";

const TAKEN_BACK = "Chrome took your tab away during this step and Tako took it back";
const PLAIN = /CDP error \([\w.]+\): (?=Chrome took your tab away|The page crashed during|Another extension's menu)/gu;
const PART_LOST = /CDP error \([\w.]+\): Target closed: CDP session \w+ detached/gu;
const PART_CLOSED = "The page, or the part of it this step was in, closed during the step, so it is not known whether the step worked. Look at the page before doing it again.";

export const wasTakenBack = (text: string): boolean => text.includes(TAKEN_BACK);

const FIELD = z.object({ is: z.enum(["whole", "other", "gone"]) });

const fieldScript = (text: string, isFill: boolean, puts: boolean) => String.raw`((text, isFill, puts) => {
  if (puts) Object.defineProperty(document, "__takoTyped", { value: document.__takoField, configurable: true });
  const field = document.__takoTyped;
  if (!field?.isConnected) return { is: "gone" };
  const line = (said) => said.replace(/\r\n?/g, "\n"), isInput = field.tagName === "INPUT", isRich = field.isContentEditable;
  const holds = () => { const said = line(isRich ? field.innerText : field.value); return isRich && !said.trim() ? "" : said; };
  const wanted = isInput ? line(text).replace(/\n+$/, "").replaceAll("\n", " ") : line(text), now = holds();
  const mayBeSent = !isFill && /[\r\n]/.test(text) && now === "";
  const fits = !(field.maxLength >= 0 && wanted.length > field.maxLength) && !(isRich && wanted.includes("\n"));
  if (puts && now !== wanted && !mayBeSent && fits && (isFill || wanted.startsWith(now)) && !field.readOnly && !field.disabled) {
    const tell = (Kind, type, more) => field.dispatchEvent(new Kind(type, { bubbles: true, composed: true, ...more }));
    tell(KeyboardEvent, "keydown", { key: "Unidentified" });
    if (isRich) field.textContent = wanted;
    else Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), "value").set.call(field, wanted);
    tell(InputEvent, "input", { data: wanted.startsWith(now) ? wanted.slice(now.length) : wanted, inputType: "insertText" });
    tell(KeyboardEvent, "keyup", { key: "Unidentified" });
    tell(Event, "change");
    tell(FocusEvent, "blur", { bubbles: false });
    tell(FocusEvent, "focusout");
  }
  return { is: mayBeSent ? "gone" : (isRich ? holds().trimEnd() === wanted.trimEnd() : holds() === wanted) ? "whole" : "other" };
})(${JSON.stringify(text)}, ${isFill}, ${puts})`;

const PAGE_REDRAWS_MS = 100;
export type Finished = z.infer<typeof FIELD>["is"];

export async function finishTyping(text: string, isFill: boolean, evaluate: (script: string) => Promise<unknown>): Promise<Finished> {
  await evaluate(fieldScript(text, isFill, true)).catch(() => null);
  await new Promise((resolve) => setTimeout(resolve, PAGE_REDRAWS_MS));
  return FIELD.parse(await evaluate(fieldScript(text, isFill, false))).is;
}

export const NOT_TAKEN = "The page did not take the text as it was given: the field holds something else now. Look at the field before you type there again.";

type Result = { isError?: boolean; content?: Array<{ type?: string; text?: string }> };
type Ask = (command: Record<string, unknown>) => ReturnType<RelayCommand>;
type Typed = { text: string; isFill: boolean } | null;
const textOf = (result: Result) => (result.content ?? []).map(({ text = "" }) => text).join("\n");
const failed = (text: string): Result => ({ isError: true, content: [{ type: "text", text }] });
const inPlainWords = (result: Result): Result => ({ ...result, content: result.content?.map((part) => part.text === undefined ? part : { ...part, text: part.text.replace(PLAIN, "").replace(PART_LOST, PART_CLOSED) }) });

async function aboutToType(tool: string | undefined, { text, clear, selector }: Record<string, unknown>, ask: Ask): Promise<Typed> {
  if (typeof text !== "string" || (tool !== "agent_browser_fill" && tool !== "agent_browser_type")) return null;
  if (tool === "agent_browser_fill" || clear === true) return { text, isFill: true };
  const read = await ask({ action: "inputvalue", selector }).catch(() => null);
  return read?.data?.value === "" ? { text, isFill: false } : null;
}

const ENTERS_LAST = /[\r\n]$/u;

async function afterTakenBack(result: unknown, typed: Typed, ask: Ask): Promise<unknown> {
  const answer = result as Result | null;
  if (!answer) return answer;
  if (!typed || !wasTakenBack(textOf(answer))) return inPlainWords(answer);
  let refusal = textOf(answer);
  const is = await finishTyping(typed.text, typed.isFill, async (script) => {
    const { success, data, error } = await ask({ action: "evaluate", script });
    if (!success) refusal = error ?? refusal;
    return data?.result;
  }).catch((): Finished => "gone");
  if (is === "gone") return inPlainWords(failed(refusal));
  if (is === "other") return failed(NOT_TAKEN);
  return { content: [{ type: "text", text: `Typed: the field holds the whole text.${!typed.isFill && ENTERS_LAST.test(typed.text) ? " It is not known whether Enter was pressed." : ""}` }] };
}

export async function finishesStep(ask: Ask, tool: string | undefined, args: Record<string, unknown>): Promise<(result: unknown) => Promise<unknown>> {
  const typed = await aboutToType(tool, args, ask);
  return (result) => afterTakenBack(result, typed, ask);
}
