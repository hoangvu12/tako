import { useEffect } from "react";

import { currentLink, useCall } from "@/lib/call/link";
import { usePlatform } from "../platform";

/** A call on the phone keeps the screen on, pauses when the app leaves the screen, and asks for the microphone again
 * when the person comes back from the phone's settings. */
export function usePhoneCallHold(): void {
  const platform = usePlatform();
  const call = useCall();
  const open = call !== null && call.phase !== "trouble" && call.phase !== "paused";
  const sounding = open && call.phase !== "connecting";
  const micRefused = call?.trouble === "mic-refused";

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

  useEffect(() => {
    if (!micRefused) return;
    return platform.onResume?.(() => currentLink()?.retry());
  }, [platform, micRefused]);
}
