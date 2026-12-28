import { Button } from "@/components/atoms/Button";
import { t } from "@/lib/i18n";
import { SettingRow, SettingsGroup, SettingsRows } from "@/components/molecules/SettingsPrimitives";

export function VoiceNotRead({ block, onTryAgain }: { block: string; onTryAgain(): void }) {
  return (
    <SettingsGroup block={block}>
      <SettingsRows>
        <SettingRow title={t("common.loadFailed")}>
          <Button size="row" data-voice-read-everything-again="" onClick={onTryAgain}>{t("common.tryAgain")}</Button>
        </SettingRow>
      </SettingsRows>
    </SettingsGroup>
  );
}
