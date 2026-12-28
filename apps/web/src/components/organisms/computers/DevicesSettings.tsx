import { useState } from "react";
import { AnimatePresence } from "motion/react";

import { t } from "@/lib/i18n";
import { useDevices, useDeviceSaves, type DeviceSaves } from "@/state/server-data/devices";
import { useScreenShared } from "@/state/server-data/screen-sharing";
import type { WireDevice } from "../../../../../../packages/shared/device-link";
import { BrowserGroup } from "@/components/organisms/settings/BrowserSettingsRows";
import { FormDialog, FormField, NavRow, NoteRow, SwitchRow, useSubPage } from "@/components/molecules/ListRows";
import { OnBotDevice } from "@/components/organisms/app-frame/OnBotDevice";
import { SettingsGroup, SettingsRows } from "@/components/molecules/SettingsPrimitives";
import { ListNotRefreshed, UntilListed } from "@/components/molecules/UntilListed";
import { textFieldCls } from "@/components/molecules/GrokDialog";
import { Laptop } from "@/icons";

const PAGE = "device:";
export const deviceOnPage = (page: string | undefined) => (page?.startsWith(PAGE) ? page.slice(PAGE.length) : undefined);

const unreachable = ({ unreachablePort }: WireDevice) => (unreachablePort === undefined ? undefined : t("settings.devices.unreachable", { port: unreachablePort }));
const statusOf = (device: WireDevice) => unreachable(device)
  ?? t(device.self ? "settings.devices.thisDevice" : device.online ? "settings.devices.online" : "settings.devices.offline");

export function DevicesGroup() {
  const { open } = useSubPage();
  const listed = useDevices(), view = listed.value;
  return (
    <SettingsGroup label={t("settings.devices.title")} hint={t("settings.devices.hint")} block="devices" actions={<ListNotRefreshed of={listed} />}>
      <SettingsRows>
        {!view && <UntilListed of={listed} />}
        {view?.devices.map((device) => (
          <NavRow key={device.id} data-device-row={device.id} icon={Laptop} title={device.name} hint={statusOf(device)}
            value={device.alwaysOn ? t("settings.devices.alwaysOn") : undefined} onClick={() => open(`${PAGE}${device.id}`, device.name)} />
        ))}
        {view?.tailnet === false && <NoteRow>{t("settings.devices.noTailscale")}</NoteRow>}
      </SettingsRows>
    </SettingsGroup>
  );
}

export function DevicePage({ deviceId }: { deviceId: string }) {
  const { open } = useSubPage();
  const listed = useDevices(), saves = useDeviceSaves(deviceId);
  const device = listed.value?.devices.find(({ id }) => id === deviceId);
  if (!listed.value) return <SettingsGroup block="device"><SettingsRows><UntilListed of={listed} /></SettingsRows></SettingsGroup>;
  if (!device) return null;
  if (!device.online) return <SettingsGroup block="device"><SettingsRows><NoteRow>{statusOf(device)}</NoteRow></SettingsRows></SettingsGroup>;

  return (
    <>
      <DeviceSettings device={device} saves={saves} onRenamed={(name) => open(`${PAGE}${deviceId}`, name)} />
      {!device.self && <OnBotDevice of={{ id: device.id, device }}><BrowserGroup /></OnBotDevice>}
    </>
  );
}

const saveError = (error: string) => t("settings.devices.saveError", { error });

function DeviceSettings({ device, saves, onRenamed }: {
  device: WireDevice;
  saves: DeviceSaves;
  onRenamed: (name: string) => void;
}) {
  const [naming, setNaming] = useState(false);
  const { alwaysOnFailed } = saves;
  return (
    <SettingsGroup block="device">
      <SettingsRows>
        <NavRow data-panel-row="device-name" title={t("settings.devices.name")} value={device.name} onClick={() => setNaming(true)} />
        <SwitchRow data-panel-row="device-always-on" title={t("settings.devices.alwaysOn")} hint={alwaysOnFailed ? <span role="alert" className="text-danger">{saveError(alwaysOnFailed)}</span> : t("settings.devices.alwaysOnHint")}
          checked={device.alwaysOn} onChange={() => void saves.setAlwaysOn(!device.alwaysOn)} />
        {device.platform === "win32" && <ShareScreenRow device={device} />}
      </SettingsRows>
      <AnimatePresence>{naming && (
        <NameDialog key="name" name={device.name} failed={saves.notRenamed} onClose={() => setNaming(false)}
          save={async (name) => { const isSaved = await saves.rename(name); if (isSaved) onRenamed(name); return isSaved; }} />
      )}</AnimatePresence>
    </SettingsGroup>
  );
}

function ShareScreenRow({ device }: { device: WireDevice }) {
  const { isShared, notSwitched, setShared } = useScreenShared(device.id);
  const [holdsUntilRestart, setHoldsUntilRestart] = useState<"on" | "off">();
  const press = async () => {
    setHoldsUntilRestart(undefined);
    const now = await setShared(!isShared).catch(() => null);
    if (now?.saved === false) setHoldsUntilRestart(now.on ? "on" : "off");
  };
  const problem = notSwitched ? saveError(notSwitched)
    : holdsUntilRestart && t(holdsUntilRestart === "on" ? "settings.devices.screenSharedForNow" : "settings.devices.screenHiddenForNow", { name: device.name });
  return (
    <>
      <SwitchRow data-panel-row="device-share" title={t("settings.devices.screenShared")} hint={t("settings.devices.screenSharedHint")}
        checked={isShared ?? false} disabled={isShared === undefined} onChange={() => void press()} />
      {problem && <NoteRow tone="danger">{problem}</NoteRow>}
    </>
  );
}

function NameDialog({ name: before, failed, save, onClose }: { name: string; failed: string | undefined; save: (name: string) => Promise<boolean>; onClose: () => void }) {
  const [name, setName] = useState(before);
  const [saving, setSaving] = useState(false);
  const [isRefused, setIsRefused] = useState(false);
  async function submit() {
    setSaving(true);
    if (await save(name.trim())) return onClose();
    setIsRefused(true);
    setSaving(false);
  }
  return (
    <FormDialog data-panel-modal="device" title={before} busy={saving} canSave={Boolean(name.trim())} error={isRefused && failed ? saveError(failed) : undefined} onSave={submit} onClose={onClose}>
      <FormField label={t("settings.devices.name")}>
        <input autoFocus value={name} disabled={saving} maxLength={60} onChange={(event) => setName(event.target.value)} className={textFieldCls} />
      </FormField>
    </FormDialog>
  );
}
