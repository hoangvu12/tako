import type { EngineWaits } from "../engine-memory.ts";
import { serverLine } from "../server-lines.ts";
import type { SteerQueueReason } from "../../../packages/shared/wire.ts";

export interface WaitWordsDeps {
  language(threadId: string): string | undefined;
  /** The record of what the turn this thread runs is waiting for. */
  held(threadId: string, why: string): void;
  changed(): void;
}

export function createWaitWords(deps: WaitWordsDeps): EngineWaits & { queued(threadId: string, reason: SteerQueueReason | undefined): string | undefined } {
  return {
    text(threadId, { first, running, ahead }) {
      const language = deps.language(threadId);
      return serverLine(language, first ? "server.memory.wait" : "server.memory.still", { running, ahead });
    },
    began(threadId, { running, ahead }) {
      deps.held(threadId, `memory: ${running} running, ${ahead} ahead`);
    },
    changed: deps.changed,
    queued(threadId, reason) {
      if (!reason) return undefined;
      return serverLine(deps.language(threadId), reason === "home-offline" ? "server.queued.homeOffline" : "server.queued.capacity");
    },
  };
}
