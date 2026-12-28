import { t } from "@/lib/i18n";
import { SettingRow, SettingsGroup, SettingsRows } from "@/components/molecules/SettingsPrimitives";

export function VoiceNotRead({ block, onTryAgain }: { block: string; onTryAgain(): void }) {
  return (
    <SettingsGroup block={block}>
      <SettingsRows>
        <SettingRow title={t("common.loadFailed")}>
          <button type="button" data-voice-read-everything-again="" className="ui-button ui-button-pill shrink-0" onClick={onTryAgain}>{t("common.tryAgain")}</button>
        </SettingRow>
      </SettingsRows>
    </SettingsGroup>
  );
}
