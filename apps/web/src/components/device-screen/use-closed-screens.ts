import { useEffect, useRef } from "react";
import type { SideTab } from "../right-side/tab-kinds";

/** A tab can close while it isn't drawn, so the app itself ends the video of the ones that went. */
export function useClosedScreens(tabs: readonly SideTab[]) {
  const before = useRef<string[]>([]);
  useEffect(() => {
    const open = tabs.flatMap((tab) => (tab.kind === "screen" ? tab.deviceId : []));
    const closed = before.current.filter((id) => !open.includes(id));
    before.current = open;
    if (closed.length) void import("./screen-stream").then(({ closeDeviceScreen }) => closed.forEach(closeDeviceScreen));
  }, [tabs]);
}
