import { computerMayOptions, stateOfComputer } from "@/lib/computer-use";
import { t } from "@/lib/i18n";
import { useComputerChoice } from "@/state/server-data/computer-use";
import { useDevices } from "@/state/server-data/devices";
import type { WireDevice } from "../../../../../../packages/shared/device-link";
import { StatusDot } from "@/components/atoms/StatusDot";
import { Button } from "@/components/atoms/Button";
import { Card } from "@/components/molecules/RowGroup";
import { ItemRow } from "@/components/molecules/Row";
import { Dropdown } from "@/components/molecules/Dropdown";
import { NotRefreshed, UntilLoaded } from "@/components/molecules/LoadFailed";

export function ComputersGroup() {
  const listed = useDevices();
  return (
    <Card label={t("permissionComputers.title")} hint={t("permissionComputers.hint")} data-settings-block="permission-computers" className="[--row-gap:8px] [--row-mark:16px]" action={<NotRefreshed of={listed} />}>
      {listed.value ? listed.value.devices.map((device) => <ComputerRow key={device.id} device={device} />) : <UntilLoaded of={listed} lines={2} />}
    </Card>
  );
}

function ComputerRow({ device }: { device: WireDevice }) {
  const { value: view, failed, askAgain, change, notChanged } = useComputerChoice(device);
  const again = () => void askAgain();
  const state = notChanged ? <span role="alert" className="text-danger">{notChanged}</span>
    : failed ? (view ? <NotRefreshed of={{ failed, askAgain: again }} /> : t("common.loadFailed"))
      : (
        <span className="flex items-center gap-1.5">
          <StatusDot tone={device.online ? "success" : "off"} />
          {stateOfComputer(device, view)}
        </span>
      );
  return (
    <ItemRow icon="display" title={device.name} hint={state}>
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
      {!view && failed && <Button size="row" onClick={again}>{t("common.tryAgain")}</Button>}
    </ItemRow>
  );
}
