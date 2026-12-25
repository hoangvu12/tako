import type { RuntimeEvent } from "./contracts.ts";

export class LiveTurns {
  readonly #byThread = new Map<string, string>();
  readonly #busy: (threadId: string) => boolean;

  constructor(busy: (threadId: string) => boolean) {
    this.#busy = busy;
  }

  onEvent(event: Pick<RuntimeEvent, "type" | "threadId" | "turnId">): void {
    if (!event.turnId) return;
    if (event.type === "turn.started") this.#byThread.set(event.threadId, event.turnId);
    else if (event.type === "turn.completed" && this.#byThread.get(event.threadId) === event.turnId) this.#byThread.delete(event.threadId);
  }

  dispatchStarted(threadId: string): void {
    this.#byThread.delete(threadId);
  }

  running(threadId: string): string | undefined {
    const turnId = this.#byThread.get(threadId);
    return turnId !== undefined && this.#busy(threadId) ? turnId : undefined;
  }
}
