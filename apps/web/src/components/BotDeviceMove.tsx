import { useEffect, useState } from "react";

import { askConfirm, type ConfirmRequest } from "@/components/ConfirmDialog";
import { activeLocale, t } from "@/lib/i18n";
import { api, type Bot } from "@/state/store";
import { ApiError } from "@/state/api";
import type { DevicesView, WireDevice } from "../../../../packages/shared/device-link";
import { viewersDefaultBot } from "../../../../packages/shared/default-bot";
import { SET_UP_AGAIN, STOPS_WORKING, type DeviceMovePlan, type StaysBehind, type StaysBehindKind } from "../../../../packages/shared/device-move";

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

function StaysBehindGroup({ heading, kinds, items }: { heading: string; kinds: readonly StaysBehindKind[]; items: StaysBehind[] }) {
  const shown = items.filter((item) => kinds.includes(item.kind));
  if (!shown.length) return null;
  const names = new Intl.ListFormat(activeLocale(), { type: "conjunction" });
  return (
    <section>
      <h3 className="m-0 text-[13px] font-medium leading-[18px] text-ink">{heading}</h3>
      <ul className="m-0 mt-1 flex list-none flex-col gap-1 p-0">
        {shown.map((item) => (
          <li key={item.kind} className="grid grid-cols-[8.5rem_1fr] gap-x-3">
            <span className="text-ink">{t(`server.moves.stays.${item.kind}`)}</span>
            {item.names.length > 0 && <span className="[overflow-wrap:anywhere]">{item.kind === "command" ? item.names.length : names.format(item.names)}</span>}
          </li>
        ))}
      </ul>
    </section>
  );
}

function confirmStaysBehind(items: StaysBehind[], device: string, words: Pick<ConfirmRequest, "title" | "body" | "confirmLabel">): Promise<boolean> {
  return askConfirm({
    ...words,
    body: (
      <>
        {words.body}
        <div className="mt-2 flex max-h-[50vh] flex-col gap-4 overflow-y-auto">
          <StaysBehindGroup heading={t("server.moves.stops")} kinds={STOPS_WORKING} items={items} />
          <StaysBehindGroup heading={t("moveDevice.setUpAgainOn", { device })} kinds={SET_UP_AGAIN} items={items} />
        </div>
      </>
    ),
    tone: "neutral",
  });
}

export async function confirmMainBotMove(bots: readonly Bot[], home: Pick<WireDevice, "id" | "name" | "self">): Promise<boolean> {
  const bot = viewersDefaultBot(bots);
  if (!bot || bot.deviceOffline || (bot.deviceOffline === undefined ? home.self : bot.deviceId === home.id)) return true;
  const { staysBehind } = await api<DeviceMovePlan>(`/api/device-moves/${bot.id}/plan?deviceId=${home.id}`);
  return !staysBehind.length || confirmStaysBehind(staysBehind, home.name, {
    title: t("moveDevice.mainBot.title", { device: home.name }),
    body: t("moveDevice.mainBot.body", { bot: bot.name }),
    confirmLabel: t("moveDevice.mainBot.confirm"),
  });
}

export async function moveBotToDevice(bot: Pick<Bot, "id" | "name">, device: WireDevice): Promise<void> {
  let confirm: string | undefined;
  for (;;) {
    try {
      await api(`/api/device-moves/${bot.id}`, { method: "POST", body: JSON.stringify({ deviceId: device.id, confirm }) });
      return;
    } catch (error) {
      const plan = planIn(error);
      if (!plan) throw error;
      if (!await confirmStaysBehind(plan.staysBehind, device.name, {
        title: t("moveDevice.title", { bot: bot.name, device: device.name }),
        confirmLabel: t("moveDevice.confirm"),
      })) return;
      confirm = plan.confirm;
    }
  }
}
