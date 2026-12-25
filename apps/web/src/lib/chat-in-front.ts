let covered = false;
let away = false;

let coverChanged: () => void = noteChatInFront;

export function setChatCovered(value: boolean): void {
  covered = value;
  coverChanged();
}

export function onChatCoverChange(listener: () => void): () => void {
  coverChanged = listener;
  return () => { coverChanged = noteChatInFront; };
}

/** The phone app went to the background or came back. Android keeps a backgrounded page running, its stream open and
 * its focus as it was, so only the app's own pause says nobody is reading. */
export function setAppAway(value: boolean): void {
  away = value;
  noteChatInFront();
}

export function appAway(): boolean {
  return away;
}

let appSaysAway = false;

/** The app reports its own pauses through `setAppAway`. On iOS a native text field holding the keyboard (the glass
 * composer) takes focus from the web view while the chat stays on screen, so the page's focus says nothing there. */
export function setAppSaysAway(value: boolean): void {
  appSaysAway = value;
  noteChatInFront();
}

export function windowInFront(doc: Pick<Document, "hasFocus"> = document): boolean {
  return !away && (appSaysAway || doc.hasFocus());
}

export function chatInFront(doc: Pick<Document, "hasFocus"> = document): boolean {
  return !covered && windowInFront(doc);
}

export const NEW_DIVIDER_AWAY_MS = 2 * 60_000;

const lastInFront = new Map<string, number>();
let shownThread: string | null = null;
let frontThread: string | null = null;

export function noteChatInFront(shown: string | null = shownThread, now = Date.now(), inFront = typeof document !== "undefined" && chatInFront()): { threadId: string; away: boolean } | null {
  shownThread = shown;
  const next = shown && inFront ? shown : null;
  if (frontThread === next) return null;
  if (frontThread) lastInFront.set(frontThread, now);
  const back = next ? { threadId: next, away: awayFromChat(next, now) } : null;
  frontThread = next;
  return back;
}

export function awayFromChat(threadId: string, now = Date.now()): boolean {
  if (threadId === frontThread) return false;
  const seen = lastInFront.get(threadId);
  return seen === undefined || now - seen >= NEW_DIVIDER_AWAY_MS;
}

export function forgetChatsInFront(): void {
  lastInFront.clear();
  shownThread = frontThread = null;
}
