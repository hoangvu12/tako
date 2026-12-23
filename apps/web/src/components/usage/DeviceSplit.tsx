import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import type { DeviceName } from "../../../../../packages/shared/device-link";
import { rowCls } from "../ListRows";

export function DeviceSplit({ total, devices }: { total: string; devices: ReadonlyArray<DeviceName & { amount: string }> | undefined }) {
  if (!devices || devices.length < 2) return null;
  return (
    <>
      <li data-usage-total="" className={cn(rowCls, "justify-between text-[13px] leading-[18px] text-ink")}>
        <span>{t("usage.devices.total")}</span>
        <span className="tabular-nums">{total}</span>
      </li>
      {devices.map((device) => (
        <li key={device.id} data-usage-device={device.id} className={cn(rowCls, "justify-between ps-[calc(var(--row-x,8px)+12px)] text-[13px] leading-[18px] text-ink-secondary")}>
          <span className="min-w-0 truncate" title={device.name}>{device.name}</span>
          <span className="shrink-0 tabular-nums">{device.amount}</span>
        </li>
      ))}
    </>
  );
}
