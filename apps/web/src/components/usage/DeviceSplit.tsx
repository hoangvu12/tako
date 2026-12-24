import { cn } from "@/lib/cn";
import { partAge, unheardDevices } from "@/lib/device-parts";
import { t } from "@/lib/i18n";
import type { DeviceName, MissingDevices } from "../../../../../packages/shared/device-link";
import { rowCls } from "../ListRows";

type Part = DeviceName & { amount: string };

export function devicesInSplit(devices: readonly DeviceName[] | undefined, heard: MissingDevices): number {
  const all = new Set([...devices ?? [], ...unheardDevices(heard)].map(({ id }) => id)).size;
  return all < 2 ? 0 : all;
}

export function DeviceSplit({ total, devices = [], heard }: { total: string; devices: readonly Part[] | undefined; heard: MissingDevices }) {
  if (!devicesInSplit(devices, heard)) return null;
  const unheard = unheardDevices(heard);
  const [own, ...others] = devices.map((device) => {
    const from = unheard.find(({ id }) => id === device.id)?.partFrom;
    return from === undefined ? device : { ...device, amount: `${device.amount} · ${partAge(from)}` };
  });
  const without = (list: readonly DeviceName[] | undefined, amount: string): Part[] => (list ?? []).filter(({ id }) => !devices.some((device) => device.id === id)).map((device) => ({ ...device, amount }));
  const rows = [...others, ...without(heard.notAskedYet, t("common.checking")), ...without(heard.missingDevices, "-")].sort((a, b) => a.name.localeCompare(b.name));
  return (
    <>
      <li data-usage-total="" className={cn(rowCls, "justify-between text-[13px] leading-[18px] text-ink")}>
        <span>{t("usage.devices.total")}</span>
        <span className="tabular-nums">{total}</span>
      </li>
      {[...(own ? [own] : []), ...rows].map((device) => (
        <li key={device.id} data-usage-device={device.id} className={cn(rowCls, "justify-between ps-[calc(var(--row-x,8px)+12px)] text-[13px] leading-[18px] text-ink-secondary")}>
          <span className="min-w-0 truncate" title={device.name}>{device.name}</span>
          <span className="shrink-0 tabular-nums">{device.amount}</span>
        </li>
      ))}
    </>
  );
}
