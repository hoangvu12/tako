import { z } from "zod";

import { LANE_BUSY } from "./browser-refusals.ts";
import { NOT_KNOWN } from "./browser/step-answer.ts";
import { jsonIn, textOf, type ToolResult } from "./computers/code-mode/script-tool.ts";
import { MAY_HAVE_PAID, purchaseGate, type Payment, type PaymentEnd } from "./purchase-gate.ts";

const SURELY_NOTHING = /nothing was done|nothing ran|nothing happened|this call did (?:nothing|not run)|had no effect there|it is switched off|^Stopped before step 1 of |^(?:\d+\. \S+ failed: )?(?:not pressed|No element on the page matches|Element (?:not found|exists but is not visible|matched multiple|'.*' is covered by ))/iu;
const SCRIPT_TOOL = "agent_browser_eval";
const NOT_TAKOS_WORDS = /^(?:The page now:|\d+\. eval )/u;
const QUOTED = /"(?:[^"\\]|\\.)*"/gu;
const PARTLY_TYPED = /^Only \d+ of \d+ lines were typed\./u;
const COMPUTER_ANSWER = z.object({ error: z.object({ disposition: z.object({ delivery: z.string() }) }) });

export function surelyDidNothing(tool: string, content: ToolResult["content"]): boolean {
  if (tool === SCRIPT_TOOL || content.some((part) => part.type === "text" && PARTLY_TYPED.test(part.text))) return false;
  return content.some((part) => {
    if (part.type !== "text" || NOT_TAKOS_WORDS.test(part.text)) return false;
    const computer = COMPUTER_ANSWER.safeParse(jsonIn(part.text)).data;
    return computer ? computer.error.disposition.delivery === "not_delivered" : part.text === LANE_BUSY || SURELY_NOTHING.test(part.text.replace(QUOTED, ""));
  });
}

function howItEnded(tool: string, result: ToolResult): PaymentEnd {
  if (result.isError) return surelyDidNothing(tool, result.content) ? "did-nothing" : "unknown";
  return textOf(result).includes(NOT_KNOWN) ? "unknown" : "paid";
}

export async function payingWith(payment: Payment | undefined, tool: string, step: () => Promise<ToolResult>): Promise<ToolResult> {
  if (!payment) return step();
  let result: ToolResult;
  try { result = await step(); }
  catch (error) {
    purchaseGate.ended(payment, "unknown");
    throw Object.assign(new Error(`${error instanceof Error ? error.message : String(error)} ${MAY_HAVE_PAID}`, { cause: error }), { status: (error as { status?: unknown }).status });
  }
  const end = howItEnded(tool, result);
  purchaseGate.ended(payment, end);
  return end === "unknown" ? { ...result, content: [...result.content, { type: "text", text: MAY_HAVE_PAID }] } : result;
}
