import { useEffect } from "react";
import { currentLink } from "@/lib/call/link";
import { useReportCallPresence } from "@/lib/call-presence";
import { isMacPlatform } from "@/lib/keyboard-shortcuts";
import { liveCallShortcut } from "@/lib/live-call-media";

export function LiveCallHost() {
  useReportCallPresence();
  useEffect(() => {
    const isMac = isMacPlatform();
    const onKey = (event: KeyboardEvent) => {
      const link = currentLink();
      const shortcut = link && link.view().phase !== "trouble" ? liveCallShortcut(event, isMac) : null;
      if (!shortcut) return;
      event.preventDefault();
      if (shortcut === "mute") link!.mute(!link!.view().muted);
      else link!.hangUp();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return null;
}
