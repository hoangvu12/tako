import { activeLocale, t } from "@/lib/i18n";
import type { DeviceName } from "../../../../packages/shared/device-link";

export function missingDevicesText(devices: readonly DeviceName[]): string {
  const names = new Intl.ListFormat(activeLocale(), { style: "long", type: "conjunction" }).format(devices.map((device) => device.name));
  return t("otherDevice.missing", { devices: names });
}
