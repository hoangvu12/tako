import { useState } from "react";

import { useDeviceUse } from "@/lib/computer-use";
import { useDevices } from "@/lib/devices";
import { t } from "@/lib/i18n";
import { friendlyError } from "@/lib/plain-error";
import { api, useStore } from "@/state/store";
import type { LocaleKey } from "@/locales";
import type { ComputerMay, ComputerUnavailable, ComputerUseView } from "../../../../packages/shared/computer-use";
import type { WireDevice } from "../../../../packages/shared/device-link";
import { NavRow, NoteRow, SelectRow, useSubPage } from "./ListRows";
import { SettingsGroup, SettingsRows } from "./SettingsPrimitives";
import { BotFace } from "./skills/parts";
import { Laptop } from "../icons";

const PAGE = "device:";
export const deviceOnPage = (page: string | undefined) => (page?.startsWith(PAGE) ? page.slice(PAGE.length) : undefined);

const WHY: Record<ComputerUnavailable, LocaleKey> = {
  offline: "settings.computers.why.offline",
  "no-app": "settings.computers.why.noApp",
  locked: "settings.computers.why.locked",
  unsupported: "settings.computers.why.unsupported",
  "older-version": "settings.computers.why.older",
};
const NO_LIST: Partial<Record<ComputerUnavailable, LocaleKey>> = {
  offline: "settings.computers.noList.offline",
  unsupported: "settings.computers.noList.unsupported",
  "older-version": "settings.computers.noList.older",
};
const MAY = [
  ["always", "settings.computers.may.always"], ["ask", "settings.computers.may.ask"], ["never", "settings.computers.may.never"],
] as const satisfies readonly (readonly [ComputerMay, LocaleKey])[];

export function OwnComputerRow({ device }: { device: WireDevice }) {
  const { open } = useSubPage();
  const [view] = useDeviceUse(device);
  return (
    <NavRow data-panel-row={`computer:${device.name}`} icon={Laptop} title={device.name}
      value={view?.unavailable ? t(WHY[view.unavailable]) : undefined} onClick={() => open(`${PAGE}${device.id}`, device.name)} />
  );
}

export function DeviceBotsPage({ deviceId }: { deviceId: string }) {
  const { state } = useStore();
  const device = useDevices()?.devices.find(({ id }) => id === deviceId);
  const [view, setView] = useDeviceUse(device);
  const [error, setError] = useState<string>();
  if (!device || !view) return null;

  const noList = view.unavailable && NO_LIST[view.unavailable];
  async function change(before: ComputerUseView, botId: string, may: ComputerMay) {
    setError(undefined);
    setView({ ...before, bots: [...before.bots.filter((bot) => bot.botId !== botId), { botId, may }] });
    try {
      setView(await api<ComputerUseView>(`/api/computer-use/${deviceId}/bots/${botId}`, { method: "PUT", body: JSON.stringify({ may }) }));
    } catch (failure) {
      setView(before);
      setError(friendlyError(failure));
    }
  }
  return (
    <SettingsGroup label={t("settings.computers.bots")} block="device-bots">
      <SettingsRows>
        {noList ? <NoteRow>{t(noList, { name: device.name })}</NoteRow> : state.bots.filter((bot) => !bot.hidden && !bot.movedTo).map((bot) => (
          <SelectRow key={bot.id} data-panel-row={`bot:${bot.name}`} leading={<BotFace bot={bot} size={24} />} title={bot.name}
            value={view.bots.find(({ botId }) => botId === bot.id)?.may ?? "ask"}
            options={MAY.map(([may, label]) => ({ value: may, label: t(label) }))}
            onChange={(may) => void change(view, bot.id, may)} />
        ))}
        {error && <NoteRow tone="danger">{error}</NoteRow>}
      </SettingsRows>
    </SettingsGroup>
  );
}
