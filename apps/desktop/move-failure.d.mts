export type MoveFailurePhase = "copy" | "freeze" | "final" | "check" | "switch";
export type MoveFailureCode = "rate_limited" | "unanswered" | "session" | "local" | "freeze" | "no_cloud" | "unreachable" | "refused" | "incomplete"
  | "not_ready" | "other_account" | "switch_refused" | "error";

export declare const FAILURE_CODES: readonly MoveFailureCode[];
export declare const SENTENCE_MAX: number;
export function rateLimited(error: unknown): boolean;
export function failureCode(error: unknown, phase: string): MoveFailureCode;
export function failureOf(error: unknown, phase: MoveFailurePhase, previous: unknown, at: number): { phase: MoveFailurePhase; code: MoveFailureCode; count: number; since: number; at: number };
