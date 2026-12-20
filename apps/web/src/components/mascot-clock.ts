import { useSyncExternalStore } from "react";

const REDUCED_MOTION = "(prefers-reduced-motion: reduce)";

const listeners = new Set<() => void>();
let unsubscribe: (() => void) | null = null;

function listen(): () => void {
  const changed = () => { for (const listener of listeners) listener(); };
  const query = globalThis.window?.matchMedia?.(REDUCED_MOTION);
  query?.addEventListener("change", changed);
  const root = globalThis.document?.documentElement;
  const appSetting = root && typeof MutationObserver === "function" ? new MutationObserver(changed) : null;
  if (root) appSetting?.observe(root, { attributes: true, attributeFilter: ["data-reduced-motion"] });
  return () => {
    query?.removeEventListener("change", changed);
    appSetting?.disconnect();
  };
}

function subscribeReducedMotion(onChange: () => void): () => void {
  listeners.add(onChange);
  unsubscribe ??= listen();
  return () => {
    listeners.delete(onChange);
    if (listeners.size > 0) return;
    unsubscribe?.();
    unsubscribe = null;
  };
}

const readReducedMotion = () =>
  globalThis.document?.documentElement.dataset.reducedMotion === "true" || (globalThis.window?.matchMedia?.(REDUCED_MOTION).matches ?? false);

export function usePrefersReducedMotion(): boolean {
  return useSyncExternalStore(subscribeReducedMotion, readReducedMotion, () => false);
}
