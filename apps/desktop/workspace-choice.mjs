// Which workspace the window shows is the person's choice. Only three things move it: their own choice (a click in the
// rail, the Server menu, a dialog they answered), a join they confirmed (a server added),
// or the chosen entry leaving the list. A server that stops answering, a restart, a sign-in screen or a link never do.
import environments from "./environments.cjs";

/** Why a write may change the active workspace. `gone`: the place the window showed can no longer be shown,
 * though its entry is still listed; `unusable`: a local data folder this launch could not start on. */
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

/** Whether showing this computer's page moves the window there, which makes it the chosen workspace. Not while the window
 * has no page yet (made again after it was closed) and a server is chosen: it is opening that server. */
export function leavesPlace({ leaving, url, serverChosen }) {
  return leaving && (Boolean(url) || !serverChosen);
}
