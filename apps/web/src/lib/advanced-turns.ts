import type { Message } from "@/state/store";
import { isToolStep } from "@/lib/activity-runs";
import { traceRootId } from "../../../../packages/shared/usage-trace";
import type { TurnDigest } from "../../../../packages/shared/digest";

/** The newest ask has tool steps after it: advanced mode is drawing its running turn line. */
export function stepsSinceAsk(messages: readonly Message[]): boolean {
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i]!.role === "user") return false;
    if (isToolStep(messages[i]!)) return true;
  }
  return false;
}

export function turnExtras(messages: readonly Message[]): { traces: Map<string, { id: string; at: number }>; details: Map<string, TurnDigest> } {
  const traces = new Map<string, { id: string; at: number }>();
  const digests = new Map<string, TurnDigest>(), replies = new Map<string, string>(), details = new Map<string, TurnDigest>();
  for (const message of messages) {
    const digest = message.digest;
    if (digest?.turnId) { traces.set(digest.turnId, { id: traceRootId(digest.threadId, digest.turnId), at: digest.at }); digests.set(digest.turnId, digest); }
    if (message.turnId && message.turnTerminal && message.role === "bot" && message.kind === "text") {
      replies.set(message.turnId, message.id);
    }
  }
  // a turn's digest lands after its reply
  for (const [turnId, replyId] of replies) { const digest = digests.get(turnId); if (digest) details.set(replyId, digest); }
  return { traces, details };
}
