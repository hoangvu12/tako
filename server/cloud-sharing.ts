// Markers that name no person, and whether a webhook drove a conversation: what came in from outside stays confined.
import { createHash } from "node:crypto";

/** The writer of a routine a bot made or changed from a conversation that a webhook drove. Never a person. */
export const CLOUD_OUTSIDE_KEY = `p_${createHash("sha256").update("cloud-outside").digest("base64url").slice(0, 22)}`;
/** The starter of a conversation nobody's session opened. Never a person. */
export const CLOUD_NOBODY_KEY = `p_${createHash("sha256").update("cloud-nobody").digest("base64url").slice(0, 22)}`;

/** A webhook drove this conversation: its record, its run, a payload posted into it, or a conversation that handed it the work. */
export function outsideDriven(threadId: string, records: {
  /** The durable record, kept once the run or hand-off that brought the work has ended. */
  marked(threadId: string): boolean;
  webhookRun(threadId: string): boolean;
  webhookPosted(threadId: string): boolean;
  handedFrom(threadId: string): Iterable<string>;
}): boolean {
  const driven = (id: string) => records.marked(id) || records.webhookRun(id) || records.webhookPosted(id);
  return driven(threadId) || [...records.handedFrom(threadId)].some(driven);
}
