import type { Message } from "@/state/store";
import { formatElapsed } from "@/lib/working-time";
import { t } from "@/lib/i18n";
import { failedTurnCause } from "../../../../packages/shared/failed-turn";
import { isStoppedTurnName } from "../../../../packages/shared/client-cancel";
import { localDay } from "@/lib/transcript-derivations";

export type TranscriptItem =
  | { kind: "message"; message: Message }
  | { kind: "run"; id: string; messages: Message[] }
  | { kind: "turn"; id: string; turnId: string; label: string; messages: Message[]; startedAt: number;
      unended?: true };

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

export const isLineOfItsOwn = (message: Message): boolean => Boolean(message.botJob || message.opened || message.event);

export function isToolStep(message: Message): message is Message & { tool: NonNullable<Message["tool"]> } {
  const tool = message.tool;
  if (message.kind !== "activity" || !tool || isLineOfItsOwn(message)) return false;
  if (message.threadRef || message.peerResume || isStatusActivity(message)) return false;
  return failedTurnCause(tool.name) === null;
}

function foldable(message: Message): boolean {
  return isToolStep(message) && message.tool.ok === true;
}

export const isAnsweredCard = ({ kind, card, helperIntro }: Message): boolean =>
  Boolean(kind === "options" && card?.requestId && !card.computer && !helperIntro && (card.answered || card.dismissed || card.expired));

const mayEndTurnUnanswered = (message: Message): boolean =>
  statusActivity(message)?.kind === "stopped" || Boolean(message.tool && !message.tool.partial && failedTurnCause(message.tool.name) !== null);

type TurnFold = Extract<TranscriptItem, { kind: "turn" }>;

function turnStartedAt(messages: readonly Message[], firstIndex: number): number {
  for (let i = firstIndex - 1; i >= 0; i -= 1) if (messages[i]!.role === "user") return messages[i]!.at;
  return messages[firstIndex]!.at;
}

export function workedLabel(elapsed: number): string {
  return elapsed >= 1_000 ? t("chat.run.workedFor", { elapsed: formatElapsed(elapsed) }) : t("chat.run.worked");
}

function settledTurnFolds(messages: Message[], folded: (message: Message, turnId: string) => boolean): {
  byAnchorId: Map<string, TurnFold>;
  hiddenIds: Set<string>;
} {
  const byAnchorId = new Map<string, TurnFold>();
  const hiddenIds = new Set<string>();

  messages.forEach((terminal, terminalIndex) => {
    if (
      terminal.role !== "bot" ||
      terminal.kind !== "text" ||
      !terminal.turnId ||
      !terminal.turnTerminal
    ) return;
    const turnId = terminal.turnId;
    const before = messages.slice(0, terminalIndex);
    const rows = before.filter((message) => folded(message, turnId));
    if (!rows.length) return;

    const firstIndex = before.findIndex((message) => message.turnId === turnId);
    const startedAt = turnStartedAt(messages, firstIndex);
    const label = workedLabel(Math.max(0, terminal.at - startedAt));
    byAnchorId.set(rows[0].id, { kind: "turn", id: `turn:${turnId}`, turnId, label, messages: rows, startedAt });
    for (const message of rows) hiddenIds.add(message.id);
  });

  return { byAnchorId, hiddenIds };
}

function advancedTurnFolds(messages: Message[]) {
  const span = new Map<string, { first: number }>();
  messages.forEach((message, index) => {
    if (message.turnId && isToolStep(message) && !span.has(message.turnId)) span.set(message.turnId, { first: index });
  });
  const inFold = (message: Message, index: number) => {
    const turn = message.turnId ? span.get(message.turnId) : undefined;
    if (!turn || index < turn.first) return false;
    return isToolStep(message) || (message.role === "bot" && message.kind === "text" && !message.turnTerminal && !message.attachments?.length);
  };
  const lastRow = new Map(messages.map((message, index) => [message.turnId, index]));
  const turnOf = new Map<string, string>();
  let around: { turnId: string; mayBeOver: boolean } | undefined;
  messages.forEach((message, index) => {
    if (message.turnId && inFold(message, index)) {
      around = { turnId: message.turnId, mayBeOver: false };
      turnOf.set(message.id, message.turnId);
    } else if (around && message.turnTerminal && message.turnId === around.turnId) around = undefined;
    else if (around && mayEndTurnUnanswered(message)) around.mayBeOver = true;
    else if (around && message.role === "user" && message.kind === "text" && !message.reaction && !message.steered) around.mayBeOver = true;
    else if (around && isAnsweredCard(message) && (!around.mayBeOver || lastRow.get(around.turnId)! > index)) turnOf.set(message.id, around.turnId);
  });
  const folds = settledTurnFolds(messages, (message, turnId) => turnOf.get(message.id) === turnId);
  const ended = new Set(messages.filter((one) => one.turnTerminal && one.turnId).map((one) => one.turnId));
  const open = new Map<string, Message[]>();
  for (const message of messages) {
    const turnId = turnOf.get(message.id);
    if (!turnId || ended.has(turnId)) continue;
    const rows = open.get(turnId) ?? [];
    rows.push(message);
    open.set(turnId, rows);
  }
  for (const [turnId, rows] of open) {
    const firstIndex = messages.findIndex((message) => message.turnId === turnId);
    const startedAt = turnStartedAt(messages, firstIndex);
    const label = workedLabel(Math.max(0, rows.at(-1)!.at - startedAt));
    folds.byAnchorId.set(rows[0]!.id, { kind: "turn", id: `turn:${turnId}`, turnId, label, messages: rows, startedAt, unended: true });
    for (const message of rows) folds.hiddenIds.add(message.id);
  }
  return folds;
}

export function groupTranscript(messages: Message[], { advanced = false }: { advanced?: boolean } = {}): TranscriptItem[] {
  const items: TranscriptItem[] = [];
  const folds = advanced ? advancedTurnFolds(messages) : settledTurnFolds(messages, (message, turnId) => message.turnId === turnId && foldable(message));
  let run: Message[] = [];
  const flush = () => {
    if (run.length > 1) items.push({ kind: "run", id: `run:${run[0].id}`, messages: run });
    else for (const message of run) items.push({ kind: "message", message });
    run = [];
  };
  for (const message of messages) {
    const turn = folds.byAnchorId.get(message.id);
    if (turn) {
      flush();
      items.push(turn);
      continue;
    }
    if (folds.hiddenIds.has(message.id) || message.reaction) continue;
    if (foldable(message)) {
      const first = run[0];
      if (
        first &&
        (first.role !== message.role ||
          first.from?.botId !== message.from?.botId ||
          localDay(first.at) !== localDay(message.at))
      ) {
        flush();
      }
      run.push(message);
      continue;
    }
    flush();
    items.push({ kind: "message", message });
  }
  flush();
  return items;
}

const MAX_NAMES = 3;

export function describeRun(messages: Message[], label: (tool: NonNullable<Message["tool"]>) => string = (tool) => tool.label ?? tool.name): string {
  const counts = new Map<string, number>();
  for (const message of messages) {
    const name = message.tool ? label(message.tool) : "";
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  const names = [...counts].map(([name, count]) => (count > 1 ? `${name} ×${count}` : name));
  const shown = names.slice(0, MAX_NAMES).join(", ");
  const rest = names.length > MAX_NAMES ? ` ${t("chat.run.more", { count: names.length - MAX_NAMES })}` : "";
  return t("chat.run.steps", { count: messages.length, tools: `${shown}${rest}` });
}
