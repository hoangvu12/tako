import { cn } from "@/lib/cn";
import { computerMayOptions, stateOfComputer } from "@/lib/computer-use";
import { t } from "@/lib/i18n";
import { useComputerChoice } from "@/state/server-data/computer-use";
import { useDevices } from "@/state/server-data/devices";
import type { WireDevice } from "../../../../../../packages/shared/device-link";
import { LabelAction, pillCls } from "@/components/molecules/ListRows";
import { ListNotRefreshed, UntilListed } from "@/components/molecules/UntilListed";
import { SettingRow, SettingsGroup, SettingsRows } from "@/components/molecules/SettingsPrimitives";
import { Dropdown } from "@/components/molecules/Dropdown";

export function ComputersGroup() {
  const listed = useDevices();
  return (
    <SettingsGroup label={t("permissionComputers.title")} hint={t("permissionComputers.hint")} block="permission-computers" actions={<ListNotRefreshed of={listed} />}>
      <SettingsRows>
        {listed.value ? listed.value.devices.map((device) => <ComputerRow key={device.id} device={device} />) : <UntilListed of={listed} />}
      </SettingsRows>
    </SettingsGroup>
  );
}

function ComputerRow({ device }: { device: WireDevice }) {
  const { value: view, failed, askAgain, change, notChanged } = useComputerChoice(device);
  const again = () => void askAgain();
  const state = notChanged ? <span role="alert" className="text-danger">{notChanged}</span>
    : failed ? (view ? <LabelAction onClick={again}>{t("common.notRefreshed")}</LabelAction> : t("common.loadFailed"))
      : (
        <span className="flex items-center gap-1.5">
          <span aria-hidden="true" className={cn("size-1.5 shrink-0 rounded-full", device.online ? "bg-success" : "bg-ink-tertiary")} />
          {stateOfComputer(device, view)}
        </span>
      );
  return (
    <SettingRow icon="display" narrowIcon title={device.name} subtitle={state}>
      {view?.may && (
        <Dropdown
          value={view.may}
          label={device.name}
          data-settings-select={`computer:${device.id}`}
          listClassName="w-[320px] max-w-[calc(100vw-16px)]"
          options={computerMayOptions()}
          onValueChange={(may) => void change(may)}
        />
      )}
      {!view && failed && <button type="button" className={pillCls} onClick={again}>{t("common.tryAgain")}</button>}
    </SettingRow>
  );
}
