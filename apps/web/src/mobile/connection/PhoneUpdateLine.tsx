import { t } from "@/lib/i18n";
import { usePlatform } from "../platform";
import { storeUrl, type PlaceCompat } from "./phone-update";
import { ApkUpdateLine, UPDATE_CARD } from "./ApkUpdateLine";

export function PhoneUpdateLine({ connection, compat }: { connection: string | null; compat: PlaceCompat }) {
  const platform = usePlatform();
  if (compat !== "phone_old") return <ApkUpdateLine hidden={!connection} />;
  return (
    <div role="status" data-phone-update className={UPDATE_CARD}>
      <p className="min-w-0 flex-1 text-[15px] text-ink">{t("mobile.update.line")}</p>
      <button type="button" className="mobile-press min-h-9 shrink-0 rounded-full bg-ink px-3.5 text-[15px] font-semibold text-app" onClick={() => void platform.openExternal(storeUrl(platform.kind))}>
        {t("mobile.update.button")}
      </button>
    </div>
  );
}
