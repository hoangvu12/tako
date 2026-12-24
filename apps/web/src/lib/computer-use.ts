import { useEffect, useState } from "react";

import { api } from "@/state/api";
import type { ComputerUseView } from "../../../../packages/shared/computer-use";
import type { WireDevice } from "../../../../packages/shared/device-link";

const OFFLINE: ComputerUseView = { unavailable: "offline", bots: [] };

export function useDeviceUse(device: Pick<WireDevice, "id" | "online"> | undefined): [ComputerUseView | null, (view: ComputerUseView) => void] {
  const [view, setView] = useState<ComputerUseView | null>(null);
  const { id, online } = device ?? {};
  useEffect(() => {
    if (!id || !online) return;
    let live = true;
    void api<ComputerUseView>(`/api/computer-use/${id}`, { background: true }).then((next) => { if (live) setView(next); }, () => {});
    return () => { live = false; };
  }, [id, online]);
  return [id && !online ? OFFLINE : view, setView];
}
