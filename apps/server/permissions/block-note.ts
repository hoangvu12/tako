import { ASK_ABOUT_BLOCKED_STEP_TOOL } from "../drivers/agents-blocked-step-tool.ts";
import { quoteInNote } from "../peer-provenance.ts";

export const NOT_ANSWERED_STEP = "Tako did not do this: the person was asked about this exact step and has not answered. Do not try or ask again before they write; tell them it was not done.";

export function blockNote(id: string, why: string | undefined): string {
  const happened = why === undefined
    ? "Tako could not check this step, so it did not run."
    : `Tako blocked this step, so it did not run. Why: ${quoteInNote(why, 500)}`;
  return `${happened} Do not get the same result another way. Take a way that is really safer, or leave it and tell the person, or let them decide: call ${ASK_ABOUT_BLOCKED_STEP_TOOL} with block "${id}", then do this exact step again.`;
}
