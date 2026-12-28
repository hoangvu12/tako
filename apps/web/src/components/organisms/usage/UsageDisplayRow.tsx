import { t } from "@/lib/i18n";
import { setUsageDisplay, useUsageDisplay } from "@/lib/usage-display";
import { ItemRow } from "@/components/molecules/ListRows";
import { SegmentedControl } from "@/components/atoms/SegmentedControl";

export function UsageDisplayRow() {
  const display = useUsageDisplay();
  return (
    <ItemRow title={t("settings.usage.display.title")}>
      <SegmentedControl
        value={display}
        label={t("settings.usage.display.title")}
        options={[{ value: "used", label: t("settings.usage.display.used") }, { value: "left", label: t("settings.usage.display.left") }]}
        onValueChange={setUsageDisplay}
      />
    </ItemRow>
  );
}
