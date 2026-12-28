import { useEffect, useRef } from "react";
import type { SideTab } from "@/components/organisms/right-side/tab-kinds";

export function useEndClosedScreens(tabs: readonly SideTab[]) {
  const before = useRef<string[]>([]);
  useEffect(() => {
    const open = tabs.flatMap((tab) => (tab.kind === "screen" ? tab.deviceId : []));
    const closed = before.current.filter((id) => !open.includes(id));
    before.current = open;
    if (closed.length) void import("./screen-stream").then(({ closeDeviceScreen }) => closed.forEach(closeDeviceScreen));
  }, [tabs]);
}
