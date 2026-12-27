/**
 * Durable payload on a learned-skill confirmation card. None of the staged
 * SKILL.md reaches the bot's enabled skill index until the user confirms; during
 * an update the approved version stays live.
 */
export type SkillRequestAction = "create" | "update";

export interface SkillRequestCardData {
  version: 1;
  requestId: string;
  botId: string;
  threadId: string;
  stagedId: string;
  action: SkillRequestAction;
  name: string;
  gist: string;
  /** Human-readable provenance retained with the installed skill. */
  source?: string;
  /** Exact, secret-scrubbed SKILL.md shown as plain text before approval. */
  preview?: string;
  /** Binds approval to the exact bytes shown in preview. */
  sha256?: string;
  /** references/<topic>.md files shown in full beside the SKILL.md; absent when the skill is SKILL.md alone. */
  references?: Array<{ path: string; content: string }>;
  /** Binds approval to the exact references shown. */
  referencesSha256?: string;
  warnings: string[];
  createdAt: number;
  /** An update that applied without a person: the SKILL.md it replaced, so
   * Undo can put it back while the skill is unchanged since. */
  previous?: { preview: string; revision: string };
  /** On cards in older chats: a review after the work wrote this change, not the bot mid-turn. */
  learnedBy?: "review";
}
