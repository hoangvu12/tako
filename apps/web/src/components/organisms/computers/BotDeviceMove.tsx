import type { Ask } from "@/components/organisms/app-frame/AskConfirm";
import { askConfirm, type ConfirmRequest } from "@/components/molecules/ConfirmDialog";
import { groupHeadCls } from "@/components/molecules/RowGroup";
import { cn } from "@/lib/cn";
import { activeLocale, t } from "@/lib/i18n";
import { ApiError } from "@/state/api";
import { sendBotToDevice, useDevices } from "@/state/server-data/devices";
import { sendHome } from "@/state/server-data/home";
import type { Bot } from "@/state/store";
import type { WireDevice } from "../../../../../../packages/shared/device-link";
import type { HomeView } from "../../../../../../packages/shared/home";
import { NOT_CHECKED, SET_UP_AGAIN, STOPS_WORKING, type DeviceMovePlan, type HomePlan, type StaysBehind, type StaysBehindKind } from "../../../../../../packages/shared/device-move";

type MovableBot = Pick<Bot, "device" | "deviceOffline">;

export function useThreadMoveTargets(bot: MovableBot | undefined): (hostedOn?: string) => WireDevice[] {
  const devices = useDevices().value?.devices ?? [];
  if (!bot || bot.deviceOffline) return () => [];
  const home = bot.device?.id ?? devices.find(({ self }) => self)?.id;
  return (hostedOn = home) => devices.filter(({ online, id }) => online && id !== hostedOn);
}

export const useMoveTargets = (bot: MovableBot | undefined): WireDevice[] => useThreadMoveTargets(bot)();

const planIn = <Plan extends DeviceMovePlan | HomePlan>(error: unknown): Plan | null =>
  error instanceof ApiError && error.status === 409 && Array.isArray(error.body?.staysBehind) ? error.body as unknown as Plan : null;

function StaysBehindGroup({ heading, kinds, items }: { heading: string; kinds: readonly StaysBehindKind[]; items: StaysBehind[] }) {
  const shown = items.filter((item) => kinds.includes(item.kind));
  if (!shown.length) return null;
  const names = new Intl.ListFormat(activeLocale(), { type: "conjunction" });
  return (
    <section>
      <h3 className={cn(groupHeadCls, "m-0")}>{heading}</h3>
      <ul className="m-0 mt-1 flex list-none flex-col gap-1 p-0">
        {shown.map((item) => (
          <li key={item.kind} className="grid grid-cols-[8.5rem_1fr] gap-x-3">
            <span className="text-ink">{t(`server.moves.stays.${item.kind}`)}</span>
            {item.names.length > 0 && <span className="[overflow-wrap:anywhere]">{names.format(item.names)}</span>}
          </li>
        ))}
      </ul>
    </section>
  );
}

function confirmStaysBehind(ask: Ask, items: StaysBehind[], device: string, words: Pick<ConfirmRequest, "title" | "body" | "confirmLabel">): Promise<boolean> {
  return ask({
    ...words,
    body: (
      <>
        {words.body}
        <div className="mt-2 flex max-h-[50vh] flex-col gap-4 overflow-y-auto">
          <StaysBehindGroup heading={t("server.moves.stops")} kinds={STOPS_WORKING} items={items} />
          <StaysBehindGroup heading={t("moveDevice.setUpAgainOn", { device })} kinds={SET_UP_AGAIN} items={items} />
          <StaysBehindGroup heading={t("server.moves.notChecked")} kinds={NOT_CHECKED} items={items} />
        </div>
      </>
    ),
    tone: "neutral",
  });
}

export async function changeHome(home: Pick<WireDevice, "id" | "name">): Promise<HomeView | null> {
  let confirm: string | undefined;
  for (;;) {
    try {
      return await sendHome(home.id, confirm);
    } catch (error) {
      const plan = planIn<HomePlan>(error);
      if (!plan) throw error;
      if (!await confirmStaysBehind(askConfirm, plan.staysBehind, home.name, {
        title: t("moveDevice.mainBot.title", { device: home.name }),
        body: plan.moves ? t("moveDevice.mainBot.body", { bot: plan.moves }) : t("moveDevice.mainBot.joins"),
        confirmLabel: t("moveDevice.mainBot.confirm"),
      })) return null;
      confirm = plan.confirm;
    }
  }
}

export async function moveBotToDevice(bot: Pick<Bot, "id" | "name">, device: WireDevice, ask: Ask): Promise<void> {
  let confirm: string | undefined;
  for (;;) {
    try {
      await sendBotToDevice(bot.id, device.id, confirm);
      return;
    } catch (error) {
      const plan = planIn<DeviceMovePlan>(error);
      if (!plan) throw error;
      if (!await confirmStaysBehind(ask, plan.staysBehind, device.name, {
        title: t("moveDevice.title", { bot: bot.name, device: device.name }),
        confirmLabel: t("moveDevice.confirm"),
      })) return;
      confirm = plan.confirm;
    }
  }
}
