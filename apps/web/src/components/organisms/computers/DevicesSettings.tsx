import { useState } from "react";
import { WindowPresence } from "@/components/molecules/Window";

import { t } from "@/lib/i18n";
import { useDevices, useDeviceSaves, type DeviceSaves } from "@/state/server-data/devices";
import { useScreenShared } from "@/state/server-data/screen-sharing";
import type { WireDevice } from "../../../../../../packages/shared/device-link";
import { TextField } from "@/components/atoms/TextField";
import { BrowserGroup } from "@/components/organisms/settings/BrowserSettingsRows";
import { FormDialog, FormField } from "@/components/molecules/FormDialog";
import { NavRow, NoteRow } from "@/components/molecules/Row";
import { SwitchRow } from "@/components/molecules/ControlRows";
import { useSubPage, type SubPageNav } from "@/components/molecules/sub-page";
import { OnBotDevice } from "@/components/organisms/app-frame/OnBotDevice";
import { levelOnPage, levelPage } from "@/components/organisms/projects/add-levels";
import { WorktreeFolderPages, WorktreesGroup, WorktreesPage, type WorktreePage } from "./WorktreeSettings";
import { Card, RowSection, Rows } from "@/components/molecules/RowGroup";
import { Laptop } from "@/icons";
import { NotRefreshed, UntilLoaded } from "@/components/molecules/LoadFailed";

const PAGE = "device:";
interface PageOfDevice { id: string; worktrees?: WorktreePage | "other-folder" }
export function deviceOnPage({ at, stack = [] }: Pick<SubPageNav, "at" | "stack">): PageOfDevice | undefined {
  const page = levelOnPage(at) ? stack.findLast(({ id }) => id.startsWith(PAGE))?.id : at;
  if (!page?.startsWith(PAGE)) return undefined;
  const [id, worktrees] = page.slice(PAGE.length).split("/") as [string, WorktreePage?];
  return { id, worktrees: levelOnPage(at) ? "other-folder" : worktrees };
}

const unreachable = ({ unreachablePort }: WireDevice) => (unreachablePort === undefined ? undefined : t("settings.devices.unreachable", { port: unreachablePort }));
const statusOf = (device: WireDevice) => unreachable(device)
  ?? t(device.self ? "settings.devices.thisDevice" : device.online ? "settings.devices.online" : "settings.devices.offline");

export function DevicesGroup() {
  const { open } = useSubPage();
  const listed = useDevices(), view = listed.value;
  return (
    <Card label={t("settings.devices.title")} hint={t("settings.devices.hint")} data-settings-block="devices" action={<NotRefreshed of={listed} />}>
      {!view && <UntilLoaded of={listed} lines={2} />}
      {view?.devices.map((device) => (
        <NavRow key={device.id} data-device-row={device.id} icon={Laptop} title={device.name} hint={statusOf(device)}
          value={device.alwaysOn ? t("settings.devices.alwaysOn") : undefined} onClick={() => open(`${PAGE}${device.id}`, device.name)} />
      ))}
      {view?.tailnet === false && <NoteRow>{t("settings.devices.noTailscale")}</NoteRow>}
    </Card>
  );
}

export function DevicePage({ deviceId, worktrees }: { deviceId: string; worktrees?: PageOfDevice["worktrees"] }) {
  const { open } = useSubPage();
  const listed = useDevices(), saves = useDeviceSaves(deviceId);
  const device = listed.value?.devices.find(({ id }) => id === deviceId);
  if (!listed.value) return <Card data-settings-block="device"><UntilLoaded of={listed} lines={2} /></Card>;
  if (!device) return null;
  if (!device.online) return <Card data-settings-block="device"><NoteRow>{statusOf(device)}</NoteRow></Card>;

  const chooseFolder = () => {
    const page = levelPage({ at: "device", id: deviceId, name: device.name }, true);
    open(page.id, page.title);
  };
  const settings = worktrees === "other-folder" ? <WorktreeFolderPages /> : worktrees ? <WorktreesPage page={worktrees} onOtherFolder={chooseFolder} /> : (
    <>
      <WorktreesGroup onOpen={(page, title) => open(`${PAGE}${deviceId}/${page}`, title)} />
      {!device.self && <BrowserGroup />}
    </>
  );
  const onIt = device.self ? settings : <OnBotDevice of={{ id: device.id, device }}>{settings}</OnBotDevice>;
  if (worktrees) return onIt;
  return (
    <>
      <DeviceSettings device={device} saves={saves} onRenamed={(name) => open(`${PAGE}${deviceId}`, name)} />
      {onIt}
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
    <RowSection data-settings-block="device">
      <Rows>
        <NavRow data-panel-row="device-name" title={t("settings.devices.name")} value={device.name} onClick={() => setNaming(true)} />
        <SwitchRow data-panel-row="device-always-on" title={t("settings.devices.alwaysOn")} hint={t("settings.devices.alwaysOnHint")} error={alwaysOnFailed && saveError(alwaysOnFailed)}
          checked={device.alwaysOn} onChange={() => void saves.setAlwaysOn(!device.alwaysOn)} />
        {device.platform === "win32" && <ShareScreenRow device={device} />}
      </Rows>
      <WindowPresence>{naming && (
        <NameDialog key="name" name={device.name} failed={saves.notRenamed} onClose={() => setNaming(false)}
          save={async (name) => { const isSaved = await saves.rename(name); if (isSaved) onRenamed(name); return isSaved; }} />
      )}</WindowPresence>
    </RowSection>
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
        <TextField autoFocus value={name} disabled={saving} maxLength={60} onValueChange={setName} />
      </FormField>
    </FormDialog>
  );
}
