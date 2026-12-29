import { z } from "zod";

import { CLEARING_DAYS, KEEP_WITH, NO_CLEARING, type ClearingRules, type ProjectClearing, type WorktreeSettings } from "../../../packages/shared/worktree-clearing.ts";

const days = z.number().int().min(CLEARING_DAYS.min).max(CLEARING_DAYS.max).nullable();

export const clearingRulesSchema = z.strictObject({
  deleted: z.boolean(), merged: z.boolean(), quietDays: days, archivedDays: days, unchanged: z.boolean(), keepWith: z.enum(KEEP_WITH),
}) satisfies z.ZodType<ClearingRules>;

export const worktreeSettings = (saved: Partial<WorktreeSettings> | undefined): WorktreeSettings => ({ folder: null, ...NO_CLEARING, ...saved });

export function rulesOf(project: { clearing?: ProjectClearing; clearingRules?: Partial<ClearingRules> } | undefined, computer: ClearingRules): ClearingRules {
  if (project?.clearing === "off") return NO_CLEARING;
  return project?.clearing === "own" ? { ...NO_CLEARING, ...project.clearingRules } : computer;
}
