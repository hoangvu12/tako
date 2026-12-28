import { Globe, Laptop, Smartphone } from "@/icons";
import { Badge } from "@/components/atoms/Badge";
import { Button } from "@/components/atoms/Button";
import { SwitchRow } from "@/components/molecules/ControlRows";
import { ItemRow } from "@/components/molecules/Row";
import { Rows } from "@/components/molecules/RowGroup";
import { useRelativeNow } from "@/components/organisms/sidebar/SidebarThreadRow";
import { t } from "@/lib/i18n";
import type { LinkedPhone } from "@/lib/linked-phones";
import { lastSeen } from "@/lib/pairing-time";
import type { PhoneSetupController } from "./use-phone-setup";

export function platformLabelKey(platform: string) {
  return platform === "ios" ? "settings.mobile.ios" : platform === "android" ? "settings.mobile.android" : "settings.mobile.phone";
}

export function PhoneCard({ phone, thisComputer, removing, anyRemoving, onRemove }: {
  phone: LinkedPhone;
  thisComputer?: Pick<PhoneSetupController, "busy" | "act">;
  removing: boolean;
  anyRemoving: boolean;
  onRemove: () => void;
}) {
  const { name, linked, pairedHere } = phone;
  const now = useRelativeNow();
  const busy = anyRemoving || thisComputer?.busy === true;
  return (
    <Rows>
      <ItemRow icon={Smartphone} title={name} hint={t("settings.mobile.seen", { when: lastSeen(phone.lastSeenAt, now) })}>
        {linked && <Badge>{t(platformLabelKey(linked.platform))}</Badge>}
        <Button size="row" onClick={onRemove} busy={removing} disabled={busy} aria-label={t("mobile.desktop.removePhone", { name })}>{t("settings.mobile.remove")}</Button>
      </ItemRow>
      {pairedHere && thisComputer && <>
        <SwitchRow icon={Laptop} title={t("settings.w6.phone.computerView")} label={t("remote.devices.viewAria", { name })} checked={pairedHere.cloudDesktopAccess} disabled={busy}
          onChange={() => thisComputer.act((companion) => companion.cloudDesktop(pairedHere.id, !pairedHere.cloudDesktopAccess))} />
        <SwitchRow icon={Globe} title={t("settings.w6.phone.browserControl")} label={t("remote.devices.browserAria", { name })} checked={pairedHere.browserControlAccess === true} disabled={busy}
          onChange={() => thisComputer.act((companion) => companion.browserControl(pairedHere.id, !pairedHere.browserControlAccess))} />
      </>}
    </Rows>
  );
}
