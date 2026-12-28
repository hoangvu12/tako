/** A phone's timers sleep in the background. */
export function onDeviceBack(again: () => void): () => void {
  const back = () => { if (globalThis.document?.visibilityState !== "hidden") again(); };
  globalThis.window?.addEventListener("online", back);
  globalThis.document?.addEventListener("visibilitychange", back);
  return () => {
    globalThis.window?.removeEventListener("online", back);
    globalThis.document?.removeEventListener("visibilitychange", back);
  };
}
