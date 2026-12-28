import { type SavedStorage } from "@/lib/saved";

const PRIOR_RUN_KEYS = ["tako-skin", "tako-installed", "tako-email-gate", "tako-drafts", "tako-show-threads"] as const;

export function hasPriorRun(store: Pick<SavedStorage, "getItem"> | undefined): boolean {
  try {
    return PRIOR_RUN_KEYS.some((key) => store?.getItem(key) != null);
  } catch {
    return false;
  }
}
