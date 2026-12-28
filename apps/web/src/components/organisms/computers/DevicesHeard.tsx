import { isAsking } from "@/lib/device-parts";
import { t } from "@/lib/i18n";
import { missingDevicesText } from "@/lib/missing-devices";
import type { MissingDevices } from "../../../../../../packages/shared/device-link";
import { CloudOff } from "@/icons";

export function DevicesHeard({ of }: { of: MissingDevices | null }) {
  const asking = isAsking(of);
  if (!asking && !of?.missingDevices?.length) return null;
  const text = asking ? t("common.checking") : missingDevicesText(of!.missingDevices!);
  return (
    <span role="status" data-devices-heard="" title={text} className="flex min-w-0 flex-1 items-center justify-end gap-1.5 ps-3 text-[12px] leading-4">
      {!asking && <CloudOff size={14} aria-hidden="true" className="shrink-0" />}
      <span className="min-w-0 truncate">{text}</span>
    </span>
  );
}
