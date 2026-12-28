import type { FailedReplyReason } from "../../../../packages/shared/failed-turn.ts";
import type { CallTool } from "../look-ups/contract.ts";

export interface OpenThinker {
  instructions: string;
  tools: readonly CallTool[];
}

export type ThinkerEvent =
  | { type: "text"; delta: string }
  /** It is at work without a word yet: it thinks, or takes a step of its own. */
  | { type: "working" }
  | { type: "tool"; id: string; name: string; args: unknown; answer(text: string): void };

export class ReplyFailed extends Error {
  readonly reason: FailedReplyReason | undefined;
  constructor(message: string, reason: FailedReplyReason | undefined) {
    super(message);
    this.reason = reason;
  }
}

export interface Thinker {
  /** Resolves once the first reply can start without a start-up wait. */
  open(input: OpenThinker, signal: AbortSignal): Promise<ThinkerLine>;
}

export interface ThinkerLine {
  /** One reply. Resolves when it is complete. Aborting stops it; the line stays usable. */
  reply(said: string, on: (event: ThinkerEvent) => void, signal: AbortSignal): Promise<void>;
  /** Ends a running reply and resolves once nothing of the line is left running. */
  close(): Promise<void>;
}
