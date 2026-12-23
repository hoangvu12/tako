/** How long a vendor's sign-in may stay out before it ends with a retry. */
export const SIGN_IN_DEADLINE_MS = 10 * 60_000;
/** Back in the app this long without finishing: the sign-in was left. */
const LEFT_MS = 75_000;
/** Back in the app this long without finishing: the row offers Retry beside the sign-in still out. */
export const STALL_MS = 15_000;

/** Calls `onLeft` once the person has stayed back in this window for `graceMs` without the sign-in finishing. Going away
 * again, to the sign-in page, stops that clock. */
export function watchReturn(onLeft: () => void, graceMs = LEFT_MS): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const away = () => { clearTimeout(timer); timer = undefined; };
  const back = () => {
    if (document.visibilityState === "hidden") { away(); return; }
    timer ??= setTimeout(() => { timer = undefined; onLeft(); }, graceMs);
  };
  window.addEventListener("focus", back);
  window.addEventListener("blur", away);
  document.addEventListener("visibilitychange", back);
  return () => {
    away();
    window.removeEventListener("focus", back);
    window.removeEventListener("blur", away);
    document.removeEventListener("visibilitychange", back);
  };
}
