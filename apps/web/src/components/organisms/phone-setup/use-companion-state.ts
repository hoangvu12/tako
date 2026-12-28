import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { companionBridge } from "@/lib/companion-bridge";
import { companionStateRefreshIsCurrent, mutateCompanionBridgeState } from "@/lib/companion-state";
import { t } from "@/lib/i18n";
import { requireUserPresence } from "@/lib/user-presence";
import type { CompanionBridge, CompanionState } from "./companion-types";

export function useCompanionState() {
  const [state, setState] = useState<CompanionState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mounted = useRef(true);
  const changes = useRef(0);
  const loadInFlight = useRef<Promise<void> | null>(null);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const change = useCallback((call: () => Promise<CompanionState>) => mutateCompanionBridgeState(changes, call), []);

  const load = useCallback((): Promise<void> => {
    if (loadInFlight.current) return loadInFlight.current;
    const changesBefore = changes.current;
    const pending = (async () => {
      const companion = companionBridge();
      const next = companion ? await companion.state().catch(() => null) : null;
      if (mounted.current && next && companionStateRefreshIsCurrent(changes, changesBefore)) setState(next);
    })().finally(() => {
      if (loadInFlight.current === pending) loadInFlight.current = null;
    });
    loadInFlight.current = pending;
    return pending;
  }, []);

  useEffect(() => { void load(); }, [load]);

  const act = useCallback(async (call: (companion: CompanionBridge) => Promise<CompanionState>) => {
    const companion = companionBridge();
    if (!companion) return;
    setBusy(true);
    setError(null);
    try {
      const next = await change(() => call(companion));
      if (mounted.current) setState(next);
    } catch {
      if (mounted.current) setError(t("phone.error.remoteUpdate"));
    } finally {
      if (mounted.current) setBusy(false);
    }
  }, [change]);

  return { state, setState, busy, error, setError, mounted, load, act, change };
}

export function usePresenceGate(mounted: RefObject<boolean>) {
  const presence = useRef<"none" | "asking" | "granted">("none");
  const afterPresence = useCallback((run: () => void) => {
    if (presence.current === "granted") {
      run();
      return;
    }
    if (presence.current === "asking") return;
    presence.current = "asking";
    void requireUserPresence().then((ok) => {
      if (presence.current !== "asking") return;
      presence.current = ok ? "granted" : "none";
      if (ok && mounted.current) run();
    });
  }, [mounted]);
  const forgetPresence = useCallback(() => { presence.current = "none"; }, []);
  return { afterPresence, forgetPresence };
}
