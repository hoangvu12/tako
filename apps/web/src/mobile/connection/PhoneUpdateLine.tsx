import { t } from "@/lib/i18n";
import { usePlatform } from "../platform";
import { ANDROID_APP_URL, type PlaceCompat } from "./phone-update";
import { ApkUpdateLine, UPDATE_CARD } from "./ApkUpdateLine";
import { Button } from "@/components/atoms/Button";

export function PhoneUpdateLine({ connection, compat }: { connection: string | null; compat: PlaceCompat }) {
  const platform = usePlatform();
  if (compat !== "phone_old") return <ApkUpdateLine hidden={!connection} />;
  return (
    <div role="status" data-phone-update className={UPDATE_CARD}>
      <p className="min-w-0 flex-1 text-[15px] text-ink">{t("mobile.update.line")}</p>
      <Button size="row" look="primary" onClick={() => void platform.openExternal(ANDROID_APP_URL)}>
        {t("mobile.update.button")}
      </Button>
    </div>
  );
}
