import type { ReactNode } from "react";

import { useDevices } from "@/state/server-data/devices";
import { t } from "@/lib/i18n";
import { useOtherDevice } from "@/lib/other-device";
import { useStore, type Bot } from "@/state/store";
import { Card } from "@/components/molecules/RowGroup";
import { NoteRow } from "@/components/molecules/Row";
import { OffReason } from "@/components/molecules/StaysOff";
import { OffWhileOffline } from "@/components/organisms/app-frame/OfflineDevice";
import { OnBotDevice } from "@/components/organisms/app-frame/OnBotDevice";
import { Dropdown } from "@/components/molecules/Dropdown";

type OtherDevice = NonNullable<Bot["device"]>;

export function SettingsDevicePicker({ picked, onPick }: { picked: OtherDevice | undefined; onPick: (device: OtherDevice | undefined) => void }) {
  const devices = useDevices().value?.devices ?? [];
  const here = devices.find(({ self }) => self);
  if (!here || devices.length < 2) return null;
  return (
    <div data-settings-header-actions="" className="-my-[3px]">
      <Dropdown
        label={t("deviceMenu.device")}
        data-settings-select="device"
        value={picked?.id ?? here.id}
        options={devices.map(({ id, name, online }) => ({ value: id, label: online ? name : t("otherDevice.offline.row", { device: name }), disabled: !online }))}
        onValueChange={(picked) => {
          const { id, name } = devices.find((device) => device.id === picked)!;
          onPick(id === here.id ? undefined : { id, name });
        }}
      />
    </div>
  );
}

export function OnSettingsDevice({ picked, children }: { picked: OtherDevice | undefined; children: ReactNode }) {
  const device = useDevices().value?.devices.find(({ id }) => id === picked?.id);
  return (
    <OnBotDevice of={{ id: "settings", device: picked, deviceOffline: device?.online === false }}>
      <OnceRead><OffWhileOffline><OffReason />{children}</OffWhileOffline></OnceRead>
    </OnBotDevice>
  );
}

function OnceRead({ children }: { children: ReactNode }) {
  const { state } = useStore();
  const device = useOtherDevice();
  if (!device || (state.config && state.instances.length)) return children;
  return <Card><NoteRow>{device.offline ? t("otherDevice.offline.row", { device: device.name }) : t("common.checking")}</NoteRow></Card>;
}
