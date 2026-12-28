import { useSyncExternalStore } from "react";
import { t } from "@/lib/i18n";
import { subscribeTextSize, readTextSize, TEXT_SIZES, setTextSize } from "../text-scale";
import { Sheet } from "../Sheet";
import { PickList } from "./PickList";

export function TextSizePage() {
  const size = useSyncExternalStore(subscribeTextSize, readTextSize, () => "system" as const);
  return (
    <Sheet open onClose={() => {}} title={t("mobile.settings.textSize")}>
      <div className="px-4">
        <p data-text-size-sample="" className="mb-7 rounded-card bg-ink/[0.05] px-[14px] py-2 text-title font-[450] text-ink">{t("mobile.settings.textSize.sample")}</p>
        <PickList label={t("mobile.settings.textSize")} picked={size} onPick={setTextSize}
          choices={TEXT_SIZES.map((choice) => ({ value: choice, label: t(`mobile.settings.textSize.${choice}`) }))} />
      </div>
    </Sheet>
  );
}
