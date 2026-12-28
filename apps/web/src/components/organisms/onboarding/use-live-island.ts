import { useCallback, useEffect, useRef, useState } from "react";
import type { AmbientAppBridge } from "@/ambient/types";

export type IslandChoice = "notch" | "dock";

export function useLiveIsland(armed: boolean) {
  const bridge = window.takoDesktop?.ambient as AmbientAppBridge | undefined;
  const [live, setLive] = useState(false);
  const turnedOn = useRef(false);
  const decided = useRef(false);
  useEffect(() => {
    if (!bridge || !armed) return;
    let active = true;
    void bridge.prefs().then(async (prefs) => {
      if (!active || !prefs.available || decided.current) return;
      if (!prefs.island) {
        await bridge.set({ island: true });
        turnedOn.current = true;
      }
      if (active) setLive(true);
    }).catch(() => {});
    return () => { active = false; };
  }, [bridge, armed]);
  useEffect(() => () => {
    if (!decided.current && turnedOn.current) void bridge?.set({ island: false }).catch(() => {});
  }, [bridge]);
  const choose = useCallback(async (choice: IslandChoice) => {
    decided.current = true;
    if (!bridge) return;
    await bridge.set(choice === "notch" ? { island: true } : { island: false, dock: true });
  }, [bridge]);
  return { live, choose };
}
