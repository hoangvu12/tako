import { useState } from "react";

import { useDeviceUse } from "@/lib/computer-use";
import { t } from "@/lib/i18n";
import { friendlyError } from "@/lib/plain-error";
import { api, useStore } from "@/state/store";
import type { LocaleKey } from "@/locales";
import type { ComputerMay, ComputerUnavailable, ComputerUseView } from "../../../../packages/shared/computer-use";
import type { WireDevice } from "../../../../packages/shared/device-link";
import { BotAvatar } from "./Avatar";
import { NoteRow, SelectRow } from "./ListRows";
import { SettingsGroup, SettingsRows } from "./SettingsPrimitives";

const NO_LIST: Partial<Record<ComputerUnavailable, LocaleKey>> = {
  offline: "settings.devices.noList.offline",
  "no-app": "settings.devices.noList.noApp",
  unsupported: "settings.devices.noList.unsupported",
  "older-version": "settings.devices.noList.older",
};
const MAY = [
  ["always", "settings.devices.may.always"], ["ask", "settings.devices.may.ask"], ["never", "settings.devices.may.never"],
] as const satisfies readonly (readonly [ComputerMay, LocaleKey])[];

export function DeviceBots({ device, unreachable }: { device: WireDevice; unreachable?: string }) {
  const { state } = useStore();
  const [view, setView] = useDeviceUse(device);
  const [error, setError] = useState<string>();
  if (!view) return null;

  const noList = view.unavailable && NO_LIST[view.unavailable];
  async function change(before: ComputerUseView, botId: string, may: ComputerMay) {
    setError(undefined);
    setView({ ...before, bots: [...before.bots.filter((bot) => bot.botId !== botId), { botId, may }] });
    try {
      setView(await api<ComputerUseView>(`/api/computer-use/${device.id}/bots/${botId}`, { method: "PUT", body: JSON.stringify({ may }) }));
    } catch (failure) {
      setView(before);
      setError(friendlyError(failure));
    }
  }
  return (
    <SettingsGroup label={t("settings.devices.bots")} block="device-bots">
      <SettingsRows>
        {noList ? <NoteRow>{unreachable ?? t(noList, { name: device.name })}</NoteRow> : state.bots.filter((bot) => !bot.hidden && !bot.movedTo).map((bot) => (
          <SelectRow key={bot.id} data-panel-row={`bot:${bot.name}`} leading={<BotAvatar bot={bot} size={24} animated={false} trackPointer={false} />} title={bot.name}
            value={view.bots.find(({ botId }) => botId === bot.id)?.may ?? "ask"}
            options={MAY.map(([may, label]) => ({ value: may, label: t(label) }))}
            onChange={(may) => void change(view, bot.id, may)} />
        ))}
        {error && <NoteRow tone="danger">{error}</NoteRow>}
      </SettingsRows>
    </SettingsGroup>
  );
}
