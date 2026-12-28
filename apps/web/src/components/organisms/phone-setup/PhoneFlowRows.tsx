import { t } from "@/lib/i18n";
import { Button } from "@/components/atoms/Button";
import { ItemRow } from "@/components/molecules/Row";
import type { PhoneSetupController } from "./use-phone-setup";

export function AnywhereUnavailableRows({ c }: { c: PhoneSetupController }) {
  return (
    <ItemRow title={t("phone.wifiSlow.title")} hint={<span role="alert">{t("phone.wifiSlow.detail")}</span>}>
      <Button size="row" busy={c.busy} onClick={c.useLocal}>{t("common.tryAgain")}</Button>
      <Button size="row" onClick={c.cancel}>{t("phone.back")}</Button>
    </ItemRow>
  );
}
