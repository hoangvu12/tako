import type { ReactNode } from "react";

import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { useOtherDevice } from "@/lib/other-device";
import { CloudOff } from "../icons";

export function OfflineLine({ name }: { name: string }) {
  const device = useOtherDevice();
  if (!device?.offline) return null;
  return (
    <p role="status" data-device-offline-line="" className="mb-3 flex items-start justify-center gap-2 px-2 pt-2 text-[13px] leading-[18px] text-ink-secondary">
      <CloudOff size={16} aria-hidden="true" className="mt-px shrink-0" />
      <span className="min-w-0">{t("otherDevice.offline.settings", { name, device: device.name })}</span>
    </p>
  );
}

/** Turns off every control inside while the device that would save it is offline. */
export function OffWhileOffline({ children }: { children: ReactNode }) {
  const offline = useOtherDevice()?.offline;
  return <fieldset disabled={offline} className={cn(offline ? "m-0 min-w-0 border-0 p-0 opacity-50" : "contents")}>{children}</fieldset>;
}
