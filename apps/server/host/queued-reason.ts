import type { PersonWaitKind } from "../../../packages/shared/person-wait.ts";
import type { HandoffView } from "../coordinator.ts";

export interface QueuedReasonDeps {
  botName(botId: string): string | undefined;
  waitsForComputer(node: HandoffView): boolean;
  threadBusy(botId: string, threadId: string): boolean;
  slots(botId: string): { busy: number; limit: number };
  behindPerson(node: HandoffView): { kind: PersonWaitKind; title: string } | undefined;
}

export function createQueuedReason(deps: QueuedReasonDeps) {
  return (node: HandoffView): string => {
    const card = deps.behindPerson(node);
    if (card) return `waiting for a free slot: that bot is waiting on the person's ${card.kind === "question" ? "answer" : card.kind} in its thread ${JSON.stringify(card.title)}; tell the person to open it`;
    const name = deps.botName(node.botId) ?? "that bot";
    if (deps.waitsForComputer(node)) return "waiting for the computer it needs, which another turn is using";
    if (deps.threadBusy(node.botId, node.threadId)) return "waiting for an earlier turn in that thread to finish";
    const { busy, limit } = deps.slots(node.botId);
    if (busy >= limit) return `waiting for a free thread slot: ${name} is already running ${busy} of ${limit} threads at once`;
    return "waiting for that bot to be free";
  };
}
