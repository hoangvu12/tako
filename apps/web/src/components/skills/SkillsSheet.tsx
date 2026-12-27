import { t } from "@/lib/i18n";
import type { Bot } from "@/state/store";
import { AdminOnly } from "../AdminOnly";
import type { useBotSettingsDerived } from "../bot-settings/useBotSettingsDerived";
import { SheetPane } from "../ListRows";
import { SkillsPane } from "./SkillsPane";

export function SkillsSheet({ bot, derived }: { bot: Bot; derived: ReturnType<typeof useBotSettingsDerived> }) {
  return (
    <SheetPane data-panel-modal="skills" title={t("botPanel.ui.botSettingsSimpleSkills")}>
      <AdminOnly><SkillsPane bot={bot} derived={derived} /></AdminOnly>
    </SheetPane>
  );
}
