import { useEffect, useState } from "react";

import { api } from "@/state/api";
import type { ComputerUseView } from "../../../../packages/shared/computer-use";
import type { WireDevice } from "../../../../packages/shared/device-link";

const OFFLINE: ComputerUseView = { unavailable: "offline", bots: [] };

export function useDeviceUse({ id, online }: Pick<WireDevice, "id" | "online">): [ComputerUseView | null, (view: ComputerUseView) => void] {
  const [view, setView] = useState<ComputerUseView | null>(null);
  useEffect(() => {
    if (!online) return;
    let live = true;
    void api<ComputerUseView>(`/api/computer-use/${id}`, { background: true }).then((next) => { if (live) setView(next); }, () => {});
    return () => { live = false; };
  }, [id, online]);
  return [online ? view : OFFLINE, setView];
}
