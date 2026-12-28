import { cn } from "@/lib/cn";
import { missingDevicesText } from "@/lib/missing-devices";
import type { DeviceName } from "../../../../../packages/shared/device-link";
import { CloudOff } from "@/icons";
import { rowCls } from "./ListRows";

export function MissingDevicesLine({ devices, className }: { devices: readonly DeviceName[] | undefined; className?: string }) {
  if (!devices?.length) return null;
  return (
    <p role="status" data-missing-devices="" className={cn("m-0 flex items-start gap-2 px-2 py-1.5 text-[13px] leading-[18px] text-ink-secondary", className)}>
      <CloudOff size={16} aria-hidden="true" className="mt-px shrink-0" />
      <span className="min-w-0">{missingDevicesText(devices)}</span>
    </p>
  );
}

export const MissingDevicesRow = ({ devices }: { devices: readonly DeviceName[] }) => <div className={rowCls}><MissingDevicesLine devices={devices} className="p-0" /></div>;
