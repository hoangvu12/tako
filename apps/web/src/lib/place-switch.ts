import { useEffect, useState } from "react";
import { HANDED_KEY } from "./switch-hold-key";

let opened: boolean | undefined;

export function openedBySwitch(): boolean {
  if (opened !== undefined) return opened;
  if (typeof window === "undefined") return false;
  try {
    opened = window.takoDesktop?.workspaces?.arrived?.() === true || Boolean((window as unknown as Record<string, unknown>)[HANDED_KEY]);
  } catch {
    opened = false;
  }
  return opened;
}

export function usePlaceSwitchQuiet(): boolean {
  const [switching, setSwitching] = useState(false);
  useEffect(() => window.takoDesktop?.workspaces?.onSwitching?.(setSwitching), []);
  return switching || openedBySwitch();
}

/** Tests only. */
export function forgetPlaceSwitch(): void {
  opened = undefined;
}
