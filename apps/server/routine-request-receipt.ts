import type { RoutineRequestOperation } from "../../packages/shared/routine-request.ts";

export interface RoutineRequestReceipt {
  requestId: string;
  messageId: string;
  botId: string;
  threadId: string;
  action: RoutineRequestOperation["action"];
  fingerprintVersion: 1;
  fingerprint: string;
  resultId: string;
  appliedAt: number;
}

export interface RoutineRequestCommit {
  requestId: string;
  messageId: string;
  botId: string;
  threadId: string;
  action: RoutineRequestOperation["action"];
  fingerprintVersion: 1;
  fingerprint: string;
}

export function matchingReceipt(receipts: readonly RoutineRequestReceipt[], request: RoutineRequestCommit): RoutineRequestReceipt | null {
  const receipt = receipts.find((candidate) => candidate.requestId === request.requestId);
  if (!receipt) return null;
  if (
    receipt.action !== request.action ||
    receipt.messageId !== request.messageId ||
    receipt.botId !== request.botId ||
    receipt.threadId !== request.threadId ||
    receipt.fingerprintVersion !== request.fingerprintVersion ||
    receipt.fingerprint !== request.fingerprint
  ) {
    throw new Error("Routine request receipt does not match this confirmation card");
  }
  return receipt;
}

export type RoutineRequestCommitFor<Action extends RoutineRequestOperation["action"]> =
  Omit<RoutineRequestCommit, "action"> & { action: Action };

export type RoutineChangeSource = { fromOutside: boolean; sourceThreadId?: string };

export type ResolveRoutineRequestResult =
  | { claimed: false; state: "not_found" }
  | { claimed: true; state: "invalid"; error: string; status: number }
  | { claimed: true; state: "already_settled"; behavior: string }
  | { claimed: true; state: "denied" }
  | {
      claimed: true;
      state: "applied";
      action: RoutineRequestOperation["action"];
      resultId: string;
      settlementPending?: true;
      message?: string;
    };

export type UndoRoutineRequestResult =
  | { claimed: false }
  | { claimed: true; state: "already_undone" }
  | { claimed: true; state: "invalid"; error: string; status: number; stale?: true }
  | {
      claimed: true;
      state: "undone";
      action: RoutineRequestOperation["action"];
      routineId: string;
      restoredId?: string;
      ownersBefore?: boolean;
    };
