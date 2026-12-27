import { autoApprovalChip } from "../../packages/shared/auto-approval.ts";
import { type FailedTurnTool } from "../../packages/shared/failed-turn.ts";
import { failedTurnRow } from "./failed-turn-row.ts";
import { isOutboundTool } from "../../packages/shared/outbound.ts";
import type { TurnMode } from "../../packages/shared/permissions.ts";
import type { ProviderAdapter, RequestOutcome } from "./contracts.ts";

export async function deliverFullAccessApproval(
  adapter: Pick<ProviderAdapter, "respondToRequest" | "interruptTurn"> | undefined,
  threadId: string,
  requestId: string,
  turnId?: string,
  isCurrent: () => boolean = () => false,
): Promise<RequestOutcome | "failed"> {
  if (!adapter) return "failed";
  try {
    return await adapter.respondToRequest(threadId, requestId, { behavior: "allow" });
  } catch {
    if (turnId && isCurrent()) await adapter.interruptTurn(threadId, turnId).catch(() => {});
    return "failed";
  }
}

// Tools that ask a person: a malformed AskUserQuestion falls back to the permission path, and approving it runs the tool with
// no answer ("The user did not answer the questions."), so no mode may answer one.
const ASKS_A_PERSON = new Set(["askuserquestion", "ask_user"]);

function bareToolName(tool: string): string {
  return tool.replace(/^mcp__[^_]+__/, "").toLowerCase();
}

export type AutoVerdictSource =
  | "full-access"
  | "second-ai"
  | "own-files"
  | "read-only"
  | "read-only-bot"
  | "explicit-approval-block"
  | "outbound-guard"
  | "no-grant";

export interface AutoVerdict {
  approve: string | null;
  source: AutoVerdictSource;
}

export function autoVerdict(
  mode: TurnMode,
  tool: string,
  context?: {
    /** The provider asks to widen its sandbox rather than perform one action; no remembered grant answers it. */
    requiresExplicitApproval?: boolean;
    serverAsksPerson?: boolean;
    needsCardAfterDecline?: boolean;
    /** The request only reads the bot's own files: its SOUL.md, skills, memory and conversation folders. */
    ownFilesRead?: boolean;
    /** An app tool that only reads (mcp-tool-hints.ts readsOnly): reading never asks. */
    readOnly?: boolean;
  },
): AutoVerdict {
  if (ASKS_A_PERSON.has(bareToolName(tool))) {
    return { approve: null, source: "no-grant" };
  }
  if (context?.needsCardAfterDecline) return { approve: null, source: "outbound-guard" };
  // Full's promise is literal, sandbox widening included.
  if (mode === "full") return { approve: autoApprovalChip(tool, "full access"), source: "full-access" };
  if (context?.serverAsksPerson) return { approve: null, source: "explicit-approval-block" };
  if (context?.requiresExplicitApproval) return { approve: null, source: mode === "auto" ? "second-ai" : "explicit-approval-block" };
  if (isOutboundTool(tool)) return { approve: null, source: "outbound-guard" };
  if (context?.ownFilesRead) return { approve: autoApprovalChip(tool, "its own files"), source: "own-files" };
  if (context?.readOnly) return { approve: autoApprovalChip(tool, "reads only"), source: "read-only" };
  if (mode === "read-only") return { approve: null, source: "read-only-bot" };
  if (mode === "auto") return { approve: null, source: "second-ai" };
  return { approve: null, source: "no-grant" };
}

export function undeliveredApprovalTool(
  outcome: Exclude<RequestOutcome, "allowed-once" | "unavailable"> | "failed",
  source: AutoVerdictSource,
): FailedTurnTool | { name: string; ok: false } {
  if (outcome !== "rejected") return failedTurnRow("could not deliver approval to the provider; retry the task after reconnecting.");
  const grant = source === "second-ai" ? "the second AI’s yes" : "Full access";
  return { name: `The provider rejected this action despite ${grant}.`, ok: false };
}

/** The client translates by key and falls back to this text, which the server keeps sending for older cards. */
export const HELD_NOTE = {
  "approval.held.outbound": "This sends something on your behalf, so it asks you first.",
  "approval.held.limits":
    "This loosens the AI's own safety limits, so only “Full access” can approve it automatically.",
} as const;

export type HeldNoteKey = keyof typeof HELD_NOTE;

export function approvalHeldNote(context: {
  source?: AutoVerdictSource;
  permission: boolean;
}): HeldNoteKey | undefined {
  if (!context.permission) return undefined;
  if (context.source === "outbound-guard") return "approval.held.outbound";
  if (context.source === "explicit-approval-block") return "approval.held.limits";
  return undefined;
}

export function approvalHeldReason(context: {
  source?: AutoVerdictSource;
  permission: boolean;
}): string | undefined {
  const key = approvalHeldNote(context);
  return key && HELD_NOTE[key];
}
