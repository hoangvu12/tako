import { useEffect, useState } from "react";

import { companionBridge } from "@/lib/companion-bridge";
import type { CompanionState } from "@/components/organisms/phone-setup/companion-types";

const SIDEBAR_PHONE_POLL_MS = 15_000;

type SidebarPhoneSnapshot = Pick<
  CompanionState,
  "enabled" | "devices" | "connectedDeviceIds" | "error"
>;

export function sidebarPhoneConnected(snapshot: SidebarPhoneSnapshot | null): boolean {
  return snapshot !== null && snapshot.enabled && !snapshot.error
    && snapshot.devices.some((device) => snapshot.connectedDeviceIds?.includes(device.id));
}

export function useSidebarPhoneConnected(): boolean {
  const [snapshot, setSnapshot] = useState<SidebarPhoneSnapshot | null>(null);

  useEffect(() => {
    const companion = companionBridge();
    if (!companion) {
      setSnapshot(null);
      return;
    }

    let disposed = false;
    let refreshing = false;
    const refresh = async () => {
      if (refreshing) return;
      refreshing = true;
      try {
        const next = await companion.state();
        if (!disposed) setSnapshot(next);
      } catch {
        if (!disposed) setSnapshot(null);
      } finally {
        refreshing = false;
      }
    };

    void refresh();
    const timer = window.setInterval(() => void refresh(), SIDEBAR_PHONE_POLL_MS);
    return () => {
      disposed = true;
      window.clearInterval(timer);
    };
  }, []);

  return sidebarPhoneConnected(snapshot);
}
