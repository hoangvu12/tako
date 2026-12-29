export const KEEP_WITH = ["uncommitted", "any-file", "tracked"] as const;
export type KeepWith = (typeof KEEP_WITH)[number];

export const CLEARING_DAYS = { min: 1, max: 365, start: 7 } as const;

/** When a computer clears the worktrees it made. Each rule works alone; with none on, all stay. Days: null is off. */
export interface ClearingRules {
  deleted: boolean;
  merged: boolean;
  quietDays: number | null;
  archivedDays: number | null;
  unchanged: boolean;
  keepWith: KeepWith;
}

export const NO_CLEARING: ClearingRules = { deleted: false, merged: false, quietDays: null, archivedDays: null, unchanged: false, keepWith: "uncommitted" };

export const clears = ({ deleted, merged, quietDays, archivedDays, unchanged }: ClearingRules): boolean =>
  deleted || merged || quietDays !== null || archivedDays !== null || unchanged;

/** `config.worktrees`: one computer's place for new worktrees, null for Tako's own folder, and its rules. */
export interface WorktreeSettings extends ClearingRules { folder: string | null }

export const PROJECT_CLEARING = ["off", "own"] as const;
/** Absent: the same as each computer. `own` uses the project's `clearingRules`. */
export type ProjectClearing = (typeof PROJECT_CLEARING)[number];

export const SETUP_COMMAND_MAX = 4_000;
