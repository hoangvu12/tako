import { useEffect, useState } from "react";

import { isOwnerOrAdmin, readSessionState } from "./session";

const RETRY_MS = 10_000;
let known: boolean | null = null;
let looking = false;
let place = 0;
let retry: ReturnType<typeof setTimeout> | null = null;
const listeners = new Set<(allowed: boolean | null) => void>();

function lookUp(): void {
  retry = null;
  if (known !== null || looking || !listeners.size) return;
  looking = true;
  const asked = place;
  void readSessionState()
    .then((state) => state.kind === "unreachable" ? null : isOwnerOrAdmin(state), () => null)
    .then((allowed) => {
      if (asked !== place) return;
      looking = false;
      if (allowed === null) {
        if (listeners.size) retry = setTimeout(lookUp, RETRY_MS);
        return;
      }
      known = allowed;
      for (const listener of listeners) listener(allowed);
    });
}

export function forgetOwnerOrAdmin(): void {
  place++;
  known = null;
  looking = false;
  if (retry) clearTimeout(retry);
  for (const listener of listeners) listener(null);
  lookUp();
}

export function useOwnerOrAdmin(): boolean | null {
  const [allowed, setAllowed] = useState<boolean | null>(known);
  useEffect(() => {
    listeners.add(setAllowed);
    if (known !== null) setAllowed(known);
    else if (!retry) lookUp();
    return () => {
      listeners.delete(setAllowed);
    };
  }, []);
  return allowed;
}
