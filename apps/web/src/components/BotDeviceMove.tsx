import { useEffect, useState } from "react";

import { askConfirm } from "@/components/ConfirmDialog";
import { activeLocale, t } from "@/lib/i18n";
import { api, type Bot } from "@/state/store";
import { ApiError } from "@/state/api";
import type { DevicesView, WireDevice } from "../../../../packages/shared/device-link";
import type { DeviceMovePlan, StaysBehind } from "../../../../packages/shared/device-move";

/** Where this bot can move: every online device but the one it is on. */
export function useMoveTargets(bot: Pick<Bot, "deviceId" | "deviceOffline"> | undefined): WireDevice[] {
  const [devices, setDevices] = useState<WireDevice[]>([]);
  const open = bot !== undefined;
  useEffect(() => {
    if (!open) return;
    let live = true;
    void api<DevicesView>("/api/devices", { background: true }).then(
      (view) => { if (live) setDevices(view.devices.filter((device) => device.online)); },
      () => { if (live) setDevices([]); },
    );
    return () => { live = false; };
  }, [open]);
  if (!bot || bot.deviceOffline) return [];
  return devices.filter((device) => (bot.deviceOffline === undefined ? !device.self : device.id !== bot.deviceId));
}

const planIn = (error: unknown): DeviceMovePlan | null =>
  error instanceof ApiError && error.status === 409 && Array.isArray(error.body?.staysBehind) ? error.body as unknown as DeviceMovePlan : null;

function StaysBehindList({ items }: { items: StaysBehind[] }) {
  const names = new Intl.ListFormat(activeLocale(), { type: "conjunction" });
  return (
    <ul className="m-0 mt-2 flex max-h-[40vh] list-none flex-col gap-2 overflow-y-auto p-0">
      {items.map((item) => (
        <li key={item.kind}>
          <div className="text-ink">{t(`moveDevice.stays.${item.kind}`)}</div>
          {item.names.length > 0 && <div className="[overflow-wrap:anywhere]">{names.format(item.names)}</div>}
        </li>
      ))}
    </ul>
  );
}

/** Starts the move once the person agreed to exactly what stays behind; false when they did not. */
export async function moveBotToDevice(bot: Pick<Bot, "id" | "name">, device: WireDevice): Promise<boolean> {
  let confirm: string | undefined;
  for (;;) {
    try {
      await api(`/api/device-moves/${bot.id}`, { method: "POST", body: JSON.stringify({ deviceId: device.id, confirm }) });
      return true;
    } catch (error) {
      const plan = planIn(error);
      if (!plan) throw error;
      if (!await askConfirm({
        title: t("moveDevice.title", { bot: bot.name, device: device.name }),
        body: <StaysBehindList items={plan.staysBehind} />,
        confirmLabel: t("moveDevice.confirm"),
        tone: "neutral",
      })) return false;
      confirm = plan.confirm;
    }
  }
}
