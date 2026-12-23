import { useRef, useState } from "react";
import { AnimatePresence } from "motion/react";

import { t } from "@/lib/i18n";
import { noteDevices, useDevices } from "@/lib/devices";
import { friendlyError } from "@/lib/plain-error";
import { api } from "@/state/store";
import type { WireDevice } from "../../../../packages/shared/device-link";
import type { ScreenSharing } from "../../../../packages/shared/screens";
import { FormDialog, FormField, NavRow, NoteRow, SwitchRow } from "./ListRows";
import { SettingsGroup, SettingsRows } from "./SettingsPrimitives";
import { textFieldCls } from "./ui/GrokDialog";
import { Laptop } from "../icons";

const statusOf = (device: WireDevice) => device.unreachablePort !== undefined ? t("settings.devices.unreachable", { port: device.unreachablePort })
  : t(device.self ? "settings.devices.thisDevice" : device.online ? "settings.devices.online" : "settings.devices.offline");

export function DevicesGroup() {
  const view = useDevices();
  const [editing, setEditing] = useState<WireDevice | null>(null);
  const [name, setName] = useState("");
  const [alwaysOn, setAlwaysOn] = useState(false);
  const [screenShared, setScreenShared] = useState<boolean>();
  const [shareScreen, setShareScreen] = useState<boolean>();
  const editingId = useRef<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!view) return null;

  const askSharing = (deviceId: string, change: Partial<ScreenSharing>) => api<ScreenSharing>(`/api/screens/${deviceId}/sharing`, { method: "POST", body: JSON.stringify(change) });
  const edit = (device: WireDevice) => {
    setEditing(device); setName(device.name); setAlwaysOn(device.alwaysOn); setError(null); setScreenShared(undefined); setShareScreen(undefined);
    editingId.current = device.id;
    if (device.platform === "win32") void askSharing(device.id, {}).then(({ on }) => { if (editingId.current === device.id) setScreenShared(on); }, () => {});
  };
  const close = () => { setEditing(null); editingId.current = null; };
  async function save() {
    if (!editing || saving) return;
    setSaving(true);
    setError(null);
    try {
      const saved = await api<WireDevice>(`/api/devices/${editing.id}`, { method: "PATCH", body: JSON.stringify({ name: name.trim(), alwaysOn }) });
      if (shareScreen !== undefined) {
        const { on, saved: written } = await askSharing(editing.id, { on: shareScreen });
        setScreenShared(on);
        setShareScreen(undefined);
        if (!written) return setError(t(on ? "settings.devices.screenSharedForNow" : "settings.devices.screenHiddenForNow", { name: editing.name }));
      }
      noteDevices({ ...view!, devices: view!.devices.map((device) => (device.id === saved.id ? saved : device)) });
      close();
    } catch (e) {
      setError(t("settings.devices.saveError", { error: friendlyError(e) }));
    } finally {
      setSaving(false);
    }
  }

  return (
    <SettingsGroup label={t("settings.devices.title")} hint={t("settings.devices.hint")} block="devices">
      <SettingsRows>
        {view.devices.map((device) => (
          <NavRow key={device.id} data-device-row={device.id} icon={Laptop} title={device.name} hint={statusOf(device)}
            value={device.alwaysOn ? t("settings.devices.alwaysOn") : undefined} disabled={!device.online} onClick={() => edit(device)} />
        ))}
        {!view.tailnet && <NoteRow>{t("settings.devices.noTailscale")}</NoteRow>}
      </SettingsRows>
      <AnimatePresence>{editing && (
        <FormDialog key="device" data-panel-modal="device" title={editing.name} busy={saving} canSave={Boolean(name.trim())}
          error={error ?? undefined} onSave={save} onClose={close}>
          <FormField label={t("settings.devices.name")}>
            <input autoFocus value={name} disabled={saving} maxLength={60} onChange={(event) => setName(event.target.value)} className={textFieldCls} />
          </FormField>
          <SwitchRow title={t("settings.devices.alwaysOn")} hint={t("settings.devices.alwaysOnHint")} checked={alwaysOn} disabled={saving} onChange={() => setAlwaysOn(!alwaysOn)} />
          {editing.platform === "win32" && <SwitchRow title={t("settings.devices.screenShared")} hint={t("settings.devices.screenSharedHint")} checked={shareScreen ?? screenShared ?? true}
            disabled={saving || screenShared === undefined} onChange={() => setShareScreen(!(shareScreen ?? screenShared))} />}
        </FormDialog>
      )}</AnimatePresence>
    </SettingsGroup>
  );
}
