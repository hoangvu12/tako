import { useEffect, useState } from "react";

import { useRereadOn } from "@/lib/list-changes";
import { api } from "@/state/api";
import type { ComputerUseView } from "../../../../packages/shared/computer-use";
import type { WireDevice } from "../../../../packages/shared/device-link";

const OFFLINE: ComputerUseView = { unavailable: "offline", bots: [] };

export function useDeviceUse({ id, online }: Pick<WireDevice, "id" | "online">): [ComputerUseView | null, (view: ComputerUseView) => void] {
  const [view, setView] = useState<ComputerUseView | null>(null);
  const [changes, setChanges] = useState(0);
  useEffect(() => {
    if (!online) return;
    let live = true;
    void api<ComputerUseView>(`/api/computer-use/${id}`, { background: true }).then((next) => { if (live) setView(next); }, () => {});
    return () => { live = false; };
  }, [id, online, changes]);
  useRereadOn(["computer-permissions"], () => setChanges((n) => n + 1));
  return [online ? view : OFFLINE, setView];
}
