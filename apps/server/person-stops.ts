import { isStoppedTurnName, PERSON_STOPPED_TURN_NAME, STOPPED_TURN_NAME } from "../../packages/shared/client-cancel.ts";
import type { Message } from "./store.ts";

export class PersonStops {
  readonly #byThread = new Map<string, string | undefined>();
  readonly #holding = new Set<string>();

  stop(threadId: string, turnId: string | undefined, dispatching: boolean): void {
    this.#holding.add(threadId);
    if (turnId === undefined && !dispatching) return;
    this.#byThread.set(threadId, turnId);
  }

  holds(threadId: string): boolean {
    return this.#holding.has(threadId);
  }

  stopped(threadId: string, turnId: string | undefined): boolean {
    if (!this.#byThread.has(threadId)) return false;
    const stopped = this.#byThread.get(threadId);
    return stopped === undefined || turnId === undefined || stopped === turnId;
  }

  turnStarted(threadId: string, turnId: string | undefined): void {
    this.#holding.delete(threadId);
    if (this.#byThread.has(threadId) && this.#byThread.get(threadId) !== turnId) this.#byThread.delete(threadId);
  }

  turnEnded(threadId: string, turnId: string | undefined): void {
    if (!this.#byThread.has(threadId)) return;
    const stopped = this.#byThread.get(threadId);
    if (stopped === undefined || stopped === turnId) this.#byThread.delete(threadId);
  }
}

export function stopReachesLiveTurn(named: string | undefined, live: string | undefined): boolean {
  return named === undefined || named === live;
}

export function stoppedTurnRow(
  messages: readonly Message[],
  turnId: string | undefined,
  byPerson: boolean,
): Omit<Message, "id" | "at"> | null {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const message = messages[i]!;
    if (message.role === "user") break;
    if (message.kind === "activity" && isStoppedTurnName(message.tool?.name ?? "") && message.turnId === turnId) return null;
  }
  return { role: "bot", kind: "activity", tool: { name: byPerson ? PERSON_STOPPED_TURN_NAME : STOPPED_TURN_NAME, ok: true }, turnId };
}
