import { cn } from "@/lib/cn";
import { partAge, unheardDevices } from "@/lib/device-parts";
import { t } from "@/lib/i18n";
import type { Bot } from "@/state/store";
import type { DeviceName, MissingDevices } from "../../../../../../packages/shared/device-link";
import { rowCls } from "@/components/molecules/ListRows";
import { useRelativeNow } from "@/components/organisms/sidebar/SidebarThreadRow";

type Part = DeviceName & { amount: string };

const withTotal = (devices: number) => (devices < 2 ? 0 : devices + 1);

export const rowsInSplit = (devices: readonly DeviceName[] | undefined, heard: MissingDevices) => withTotal(new Set([...devices ?? [], ...unheardDevices(heard)].map(({ id }) => id)).size);

export const likelyRowsInSplit = (bots: readonly Bot[]) => withTotal(new Set(["", ...bots.flatMap(({ device }) => device?.id ?? [])]).size);

export function DeviceSplit({ total, devices = [], heard }: { total: string; devices: readonly Part[] | undefined; heard: MissingDevices }) {
  const now = useRelativeNow();
  if (!rowsInSplit(devices, heard)) return null;
  const unheard = unheardDevices(heard);
  const [own, ...others] = devices.map((device) => {
    const from = unheard.find(({ id }) => id === device.id)?.partFrom;
    return from === undefined ? device : { ...device, amount: `${device.amount} · ${partAge(from, now)}` };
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
          <span className="flex-1 whitespace-nowrap text-end tabular-nums">{device.amount}</span>
        </li>
      ))}
    </>
  );
}
