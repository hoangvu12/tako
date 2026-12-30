import type { Message } from "@/state/store";
import { failedTurnCause } from "../../../../packages/shared/failed-turn";
import { noticeLine } from "./tool-call-view";
import { isStoppedTurnName } from "../../../../packages/shared/client-cancel";

export interface StepsItem {
  kind: "steps";
  id: string;
  turnId?: string;
  messages: Message[];
  mayBeRunning: boolean;
  endsTurn: boolean;
}

export type TranscriptItem = { kind: "message"; message: Message } | StepsItem;

export function statusActivity(message: Message): { kind: "recovery" | "notice" | "stopped"; text: string } | null {
  const name = message.kind === "activity" ? message.tool?.name : undefined;
  if (name?.startsWith("recovery:")) return { kind: "recovery", text: name.slice("recovery:".length).trim() };
  if (name?.startsWith("notice:")) return { kind: "notice", text: name.slice("notice:".length).trim() };
  if (name && isStoppedTurnName(name)) return { kind: "stopped", text: name.slice("stopped:".length).trim() };
  return null;
}

export function isStatusActivity(message: Message): boolean {
  return statusActivity(message) !== null;
}

export const isLineOfItsOwn = (message: Message): boolean => Boolean(message.toBot || message.opened || message.event);

export function isToolStep(message: Message): message is Message & { tool: NonNullable<Message["tool"]> } {
  const tool = message.tool;
  if (message.kind !== "activity" || !tool || isLineOfItsOwn(message)) return false;
  if (message.threadRef || message.peerResume || isStatusActivity(message)) return false;
  return failedTurnCause(tool.name) === null;
}

const startsATurn = (message: Message): boolean => message.role === "user" && message.kind === "text" && !message.reaction && !message.steered;

function markEnds(items: TranscriptItem[]): void {
  const ended = new Set(items.flatMap((item) => item.kind === "message" && item.message.turnTerminal ? [item.message.turnId] : []));
  const seen = new Set<string | undefined>();
  let isNewestTurn = true;
  for (const item of items.toReversed()) {
    if (item.kind === "message") {
      if (startsATurn(item.message)) isNewestTurn = false;
      continue;
    }
    item.mayBeRunning = isNewestTurn && !ended.has(item.turnId);
    item.endsTurn = ended.has(item.turnId) && !seen.has(item.turnId);
    seen.add(item.turnId);
    isNewestTurn = false;
  }
}

export function groupTranscript(messages: readonly Message[], { showsSteps, drawsNothing }: { showsSteps: boolean; drawsNothing: ReadonlySet<string> }): TranscriptItem[] {
  const items: TranscriptItem[] = [];
  let group: StepsItem | null = null;
  let heldBack: TranscriptItem[] = [];
  const close = () => {
    items.push(...heldBack);
    heldBack = [];
    group = null;
  };
  for (const message of messages) {
    if (message.reaction) continue;
    if (drawsNothing.has(message.id)) {
      heldBack.push({ kind: "message", message });
      continue;
    }
    const isStep = showsSteps && isToolStep(message);
    const isNotice = isStep && noticeLine(message.tool) !== null;
    const isNote = message.turnId !== undefined && message.role === "bot" && message.kind === "text" && !message.turnTerminal && !message.attachments?.length;
    if (group && group.turnId === message.turnId && (isStep || isNote)) {
      group.messages.push(message);
      continue;
    }
    close();
    if (isStep && !isNotice) items.push(group = { kind: "steps", id: `steps:${message.id}`, turnId: message.turnId, messages: [message], mayBeRunning: false, endsTurn: false });
    else items.push({ kind: "message", message });
  }
  close();
  markEnds(items);
  return items;
}
