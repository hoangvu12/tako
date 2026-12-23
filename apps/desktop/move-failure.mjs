// A failed pass of the one-time move to a server of the person's own (one-home.mjs): where it failed and a stable code.
import { unanswered } from "./cloud-send.mjs";

export const FAILURE_CODES = Object.freeze(["rate_limited", "unanswered", "session", "local", "freeze", "no_cloud", "unreachable", "refused", "incomplete",
  "not_ready", "other_account", "switch_refused", "error"]);
/** The codes one-home.mjs tags its own failures with. */
const TAGGED = new Set(["incomplete", "not_ready", "other_account", "switch_refused"]);
const SENT = new Map([["local", "local"], ["no_cloud", "no_cloud"], ["unreachable", "unreachable"], ["refused", "refused"], ["invalid", "refused"]]);

/** "Too many requests" (429) anywhere in an error's causes. */
export function rateLimited(error) {
  for (let at = error, depth = 0; at && depth < 5; at = at.cause, depth++) if (at.status === 429) return true;
  return false;
}

/** Why a pass failed, as one of FAILURE_CODES. A freeze only ever asks this computer's own server. */
export function failureCode(error, phase) {
  if (phase === "freeze") return "freeze";
  if (TAGGED.has(error?.code)) return error.code;
  if (rateLimited(error)) return "rate_limited";
  if (unanswered(error)) return "unanswered";
  if (error?.code === "session") return "session";
  return SENT.get(error?.code) ?? "error";
}

/** The journal's record of this failure, counted on from the one before it (`previous`) until the move is done. */
export function failureOf(error, phase, previous, at) {
  const count = Number.isSafeInteger(previous?.count) && previous.count > 0 ? previous.count + 1 : 1;
  const since = Number.isSafeInteger(previous?.since) ? previous.since : at;
  return { phase, code: failureCode(error, phase), count, since, at };
}
