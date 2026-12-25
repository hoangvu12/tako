import { useEffect, useState } from "react";
import { AnimatePresence } from "motion/react";

import { t } from "@/lib/i18n";
import { noteDevices, useDevices } from "@/lib/devices";
import { friendlyError } from "@/lib/plain-error";
import { api } from "@/state/store";
import type { WireDevice } from "../../../../packages/shared/device-link";
import type { ScreenSharing } from "../../../../packages/shared/screens";
import { BrowserGroup } from "./BrowserSettingsRows";
import { DeviceBots } from "./DeviceBots";
import { FormDialog, FormField, NavRow, NoteRow, SwitchRow, useSubPage } from "./ListRows";
import { OnBotDevice } from "./OnBotDevice";
import { SettingsGroup, SettingsRows } from "./SettingsPrimitives";
import { textFieldCls } from "./ui/GrokDialog";
import { Laptop } from "../icons";

const PAGE = "device:";
export const deviceSubPage = ({ id, name }: { id: string; name: string }) => ({ id: `${PAGE}${id}`, title: name });
export const deviceOnPage = (page: string | undefined) => (page?.startsWith(PAGE) ? page.slice(PAGE.length) : undefined);

const unreachable = ({ unreachablePort }: WireDevice) => (unreachablePort === undefined ? undefined : t("settings.devices.unreachable", { port: unreachablePort }));
const statusOf = (device: WireDevice) => unreachable(device)
  ?? t(device.self ? "settings.devices.thisDevice" : device.online ? "settings.devices.online" : "settings.devices.offline");

export function DevicesGroup() {
  const { open } = useSubPage();
  const view = useDevices();
  if (!view) return null;
  return (
    <SettingsGroup label={t("settings.devices.title")} hint={t("settings.devices.hint")} block="devices">
      <SettingsRows>
        {view.devices.map((device) => (
          <NavRow key={device.id} data-device-row={device.id} icon={Laptop} title={device.name} hint={statusOf(device)}
            value={device.alwaysOn ? t("settings.devices.alwaysOn") : undefined} onClick={() => { const page = deviceSubPage(device); open(page.id, page.title); }} />
        ))}
        {!view.tailnet && <NoteRow>{t("settings.devices.noTailscale")}</NoteRow>}
      </SettingsRows>
    </SettingsGroup>
  );
}

export function DevicePage({ deviceId }: { deviceId: string }) {
  const { open } = useSubPage();
  const view = useDevices();
  const device = view?.devices.find(({ id }) => id === deviceId);
  if (!view || !device) return null;
  if (!device.online) return <DeviceBots device={device} unreachable={unreachable(device)} />;

  async function change(settings: Partial<Pick<WireDevice, "name" | "alwaysOn">>) {
    const saved = await api<WireDevice>(`/api/devices/${deviceId}`, { method: "PATCH", body: JSON.stringify(settings) });
    noteDevices({ ...view!, devices: view!.devices.map((one) => (one.id === saved.id ? saved : one)) });
    return saved;
  }
  return (
    <>
      <DeviceSettings device={device} change={change} onRenamed={(name) => open(`${PAGE}${deviceId}`, name)} />
      <DeviceBots device={device} />
      {!device.self && <OnBotDevice of={{ id: device.id, device }}><BrowserGroup /></OnBotDevice>}
    </>
  );
}

const saveError = (error: unknown) => t("settings.devices.saveError", { error: friendlyError(error) });

function DeviceSettings({ device, change, onRenamed }: {
  device: WireDevice;
  change: (settings: Partial<Pick<WireDevice, "name" | "alwaysOn">>) => Promise<WireDevice>;
  onRenamed: (name: string) => void;
}) {
  const [naming, setNaming] = useState(false);
  const [error, setError] = useState<string>();
  return (
    <SettingsGroup block="device">
      <SettingsRows>
        <NavRow data-panel-row="device-name" title={t("settings.devices.name")} value={device.name} onClick={() => setNaming(true)} />
        <SwitchRow data-panel-row="device-always-on" title={t("settings.devices.alwaysOn")} hint={t("settings.devices.alwaysOnHint")} checked={device.alwaysOn}
          onChange={() => { setError(undefined); change({ alwaysOn: !device.alwaysOn }).catch((failure) => setError(saveError(failure))); }} />
        {device.platform === "win32" && <ShareScreenRow device={device} onError={setError} />}
        {error && <NoteRow tone="danger">{error}</NoteRow>}
      </SettingsRows>
      <AnimatePresence>{naming && (
        <NameDialog key="name" name={device.name} onClose={() => setNaming(false)} save={async (name) => onRenamed((await change({ name })).name)} />
      )}</AnimatePresence>
    </SettingsGroup>
  );
}

const POLL_MS = 3_000;
const askSharing = (deviceId: string, change: Partial<ScreenSharing>) => api<ScreenSharing>(`/api/screens/${deviceId}/sharing`, { method: "POST", body: JSON.stringify(change) });

function ShareScreenRow({ device, onError }: { device: WireDevice; onError: (error?: string) => void }) {
  const [shared, setShared] = useState<boolean>();
  useEffect(() => {
    let live = true;
    const read = () => void askSharing(device.id, {}).then(({ on }) => { if (live) setShared(on); }, () => {});
    read();
    const timer = setInterval(read, POLL_MS);
    return () => { live = false; clearInterval(timer); };
  }, [device.id]);
  async function share() {
    onError(undefined);
    try {
      const { on, saved } = await askSharing(device.id, { on: !shared });
      setShared(on);
      if (!saved) onError(t(on ? "settings.devices.screenSharedForNow" : "settings.devices.screenHiddenForNow", { name: device.name }));
    } catch (failure) {
      onError(saveError(failure));
    }
  }
  return (
    <SwitchRow data-panel-row="device-share" title={t("settings.devices.screenShared")} hint={t("settings.devices.screenSharedHint")}
      checked={shared ?? false} disabled={shared === undefined} onChange={() => void share()} />
  );
}

function NameDialog({ name: before, save, onClose }: { name: string; save: (name: string) => Promise<void>; onClose: () => void }) {
  const [name, setName] = useState(before);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string>();
  async function submit() {
    setSaving(true);
    setError(undefined);
    try {
      await save(name.trim());
      onClose();
    } catch (failure) {
      setError(saveError(failure));
      setSaving(false);
    }
  }
  return (
    <FormDialog data-panel-modal="device" title={before} busy={saving} canSave={Boolean(name.trim())} error={error} onSave={submit} onClose={onClose}>
      <FormField label={t("settings.devices.name")}>
        <input autoFocus value={name} disabled={saving} maxLength={60} onChange={(event) => setName(event.target.value)} className={textFieldCls} />
      </FormField>
    </FormDialog>
  );
}
