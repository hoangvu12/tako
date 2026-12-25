export const SEND_ORDER_WAIT_MS = 30_000;

const tails = new Map<string, { tail: Promise<void>; offline: boolean }>();

export function inThreadOrder<T>(threadId: string | undefined, post: () => Promise<T>): Promise<T> {
  if (!threadId) return post();
  const offline = globalThis.navigator?.onLine === false;
  const ahead = tails.get(threadId);
  const waitFor = ahead && (ahead.offline || offline) ? ahead.tail : null;
  const waits = waitFor !== null;
  const mine = waitFor ? Promise.race([waitFor, new Promise<void>((done) => setTimeout(done, SEND_ORDER_WAIT_MS))]).then(post) : post();
  const entry = { tail: mine.then(() => {}, () => {}), offline: offline || waits };
  tails.set(threadId, entry);
  void entry.tail.then(() => { if (tails.get(threadId) === entry) tails.delete(threadId); });
  return mine;
}
