import environments from "./environments.cjs";

export const CHOSEN = "chosen";
export const JOINED = "joined";
const ALLOWED = new Set([CHOSEN, JOINED]);

export function settledActive(before, next, why = null) {
  if (next.activeId === before.activeId || ALLOWED.has(why)) return next;
  const kept = before.activeId === environments.LOCAL_ID || next.environments.some((entry) => entry.id === before.activeId);
  return kept ? { ...next, activeId: before.activeId } : next;
}
