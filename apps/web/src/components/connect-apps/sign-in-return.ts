export const SIGN_IN_DEADLINE_MS = 10 * 60_000;
const ABANDONED_AFTER_MS = 75_000;
export const OFFER_RETRY_AFTER_MS = 15_000;

export function watchReturn(onLeft: () => void, graceMs = ABANDONED_AFTER_MS): () => void {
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
