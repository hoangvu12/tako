import type { AppCall } from "../../packages/shared/app-calls.ts";

const CREATE = "gmail_create_draft";
const isRecord = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === "object" && !Array.isArray(value);

/** Gmail has several actions that write a draft, and only one names the thread it goes in. */
export function draftDetour(call: AppCall): string | null {
  if (call.app.id !== "gmail" || !isRecord(call.arguments)) return null;
  const drafts = call.app.action === "create_draft_reply" || call.arguments.draft === true || call.arguments.draft === "true";
  return drafts ? `Write drafts with ${CREATE}. For a reply, give it the thread_id.` : null;
}

// Security invariant: reserve before dispatch, including concurrent calls and uncertain upstream failures.
export function reserveGmailDraft(call: AppCall, reserved: Set<string>): string | null {
  if (call.app.id !== "gmail" || call.app.action !== CREATE || !isRecord(call.arguments)) return null;
  const { thread_id: thread } = call.arguments;
  if (typeof thread !== "string" || !thread) return null;
  const key = JSON.stringify([call.app.account, thread]);
  if (reserved.has(key)) return "A draft for this Gmail thread was already created or attempted in this request. Read the existing drafts and update the right one by its ID. Don't create another, also not after a timeout.";
  reserved.add(key);
  return null;
}
