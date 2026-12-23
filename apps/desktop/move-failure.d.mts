export type MoveFailurePhase = "copy" | "freeze" | "final" | "check" | "switch";
/**
 * Why a pass of the move failed: `rate_limited` (the server said too many requests),
 * `unanswered` (no answer on the way to the server: no network, a timeout, a 5xx), `session` (no owner session on the server),
 * `local` (this computer's server didn't answer), `freeze` (this computer's server could not pause), `no_cloud`,
 * `unreachable` (the server answered nothing usable), `refused` (the server refused the pass), `incomplete` (the check still
 * found things missing after three passes), `not_ready` (the server stopped being ready while this computer was frozen),
 * `other_account` (another account signed in mid-move), `switch_refused` (the server didn't switch an automation on or finish
 * the move), `error` (anything else).
 */
export type MoveFailureCode = "rate_limited" | "unanswered" | "session" | "local" | "freeze" | "no_cloud" | "unreachable" | "refused" | "incomplete"
  | "not_ready" | "other_account" | "switch_refused" | "error";

export declare const FAILURE_CODES: readonly MoveFailureCode[];
export declare const SENTENCE_MAX: number;
export function rateLimited(error: unknown): boolean;
export function failureCode(error: unknown, phase: string): MoveFailureCode;
export function failureOf(error: unknown, phase: MoveFailurePhase, previous: unknown, at: number): { phase: MoveFailurePhase; code: MoveFailureCode; count: number; since: number; at: number };
