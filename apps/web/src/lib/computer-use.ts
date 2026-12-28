import { t } from "@/lib/i18n";
import type { ComputerMay, ComputerUseView } from "../../../../packages/shared/computer-use";
import type { WireDevice } from "../../../../packages/shared/device-link";

const OFFERED = ["always", "ask", "never"] as const satisfies readonly ComputerMay[];

export const computerMayOptions = (): Array<{ value: ComputerMay; label: string; hint: string }> =>
  OFFERED.map((may) => ({ value: may, label: t(`permissionComputers.${may}`), hint: t(`permissionComputers.${may}.hint`) }));

export function stateOfComputer(device: WireDevice, view: ComputerUseView | null): string {
  if (device.self) return t("permissionComputers.thisComputer");
  if (!device.online) return t("settings.devices.offline");
  return view?.unavailable === "older-version" ? t("permissionComputers.older") : t("settings.devices.online");
}
