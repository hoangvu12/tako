import { useEffect } from "react";

import { currentLink, useCall } from "@/lib/call/link";
import { usePlatform } from "../platform";

/** A call on the phone keeps the screen on and pauses when the app leaves the screen. */
export function usePhoneCallHold(): void {
  const platform = usePlatform();
  const call = useCall();
  const open = call !== null && call.phase !== "trouble" && call.phase !== "paused";
  const sounding = open && call.phase !== "connecting";

  useEffect(() => {
    if (!open) return;
    platform.keepScreenOn?.(true);
    return () => platform.keepScreenOn?.(false);
  }, [platform, open]);

  useEffect(() => {
    if (!sounding) return;
    const pause = () => currentLink()?.pause();
    const pauseWhenHidden = () => { if (document.hidden) pause(); };
    pauseWhenHidden();
    document.addEventListener("visibilitychange", pauseWhenHidden);
    const stop = platform.onPause?.(pause);
    return () => {
      document.removeEventListener("visibilitychange", pauseWhenHidden);
      stop?.();
    };
  }, [platform, sounding]);
}
