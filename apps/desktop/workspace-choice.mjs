import environments from "./environments.cjs";

export const CHOSEN = "chosen";
export const JOINED = "joined";
export const GONE = "gone";
export const UNUSABLE = "unusable";
const ALLOWED = new Set([CHOSEN, JOINED, GONE, UNUSABLE]);

/** The workspace `next` may show after `before`: its own choice when `why` allows it or the chosen entry is gone from
 * `next`, else the one chosen before. Returns `next` itself when nothing is held back. */
export function settledActive(before, next, why = null) {
  if (!before || !next || next.activeId === before.activeId || ALLOWED.has(why)) return next;
  const kept = before.activeId === environments.LOCAL_ID || next.environments.some((entry) => entry.id === before.activeId);
  return kept ? { ...next, activeId: before.activeId } : next;
}

export function leavesPlace({ leaving, url, serverChosen }) {
  return leaving && (Boolean(url) || !serverChosen);
}
