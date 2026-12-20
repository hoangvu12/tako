import { useSyncExternalStore } from "react";

const REDUCED_MOTION = "(prefers-reduced-motion: reduce)";

function subscribeReducedMotion(onChange: () => void): () => void {
  const query = globalThis.window?.matchMedia?.(REDUCED_MOTION);
  query?.addEventListener("change", onChange);
  const root = globalThis.document?.documentElement;
  const appSetting = root && typeof MutationObserver === "function" ? new MutationObserver(onChange) : null;
  if (root) appSetting?.observe(root, { attributes: true, attributeFilter: ["data-reduced-motion"] });
  return () => {
    query?.removeEventListener("change", onChange);
    appSetting?.disconnect();
  };
}

const readReducedMotion = () =>
  globalThis.document?.documentElement.dataset.reducedMotion === "true" || (globalThis.window?.matchMedia?.(REDUCED_MOTION).matches ?? false);

export function usePrefersReducedMotion(): boolean {
  return useSyncExternalStore(subscribeReducedMotion, readReducedMotion, () => false);
}
