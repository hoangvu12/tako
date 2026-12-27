import { cn } from "@/lib/cn";
import { computerMayOptions, stateOfComputer, useComputerChoice } from "@/lib/computer-use";
import { useDevices } from "@/lib/devices";
import { t } from "@/lib/i18n";
import type { ComputerMay } from "../../../../packages/shared/computer-use";
import type { WireDevice } from "../../../../packages/shared/device-link";
import { SettingRow, SettingsGroup, SettingsRows } from "./SettingsPrimitives";
import { SettingsSelect } from "./SettingsSelect";

export function ComputersGroup() {
  const devices = useDevices()?.devices;
  if (!devices) return null;
  return (
    <SettingsGroup label={t("permissionComputers.title")} hint={t("permissionComputers.hint")} block="permission-computers">
      <SettingsRows>
        {devices.map((device) => <ComputerRow key={device.id} device={device} />)}
      </SettingsRows>
    </SettingsGroup>
  );
}

function ComputerRow({ device }: { device: WireDevice }) {
  const { view, change, error } = useComputerChoice(device);
  const state = (
    <span className="flex items-center gap-1.5">
      <span aria-hidden="true" className={cn("size-1.5 shrink-0 rounded-full", device.online ? "bg-success" : "bg-ink-tertiary")} />
      {stateOfComputer(device, view)}
    </span>
  );
  return (
    <SettingRow icon="display" narrowIcon title={device.name} subtitle={state} message={error && <span role="alert" className="text-danger">{error}</span>}>
      {view?.may && (
        <SettingsSelect
          value={view.may}
          aria-label={device.name}
          data-settings-select={`computer:${device.id}`}
          menuClassName="w-[320px] max-w-[calc(100vw-16px)]"
          options={computerMayOptions()}
          onChange={(event) => void change(event.target.value as ComputerMay)}
        />
      )}
    </SettingRow>
  );
}
