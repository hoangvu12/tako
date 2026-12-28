import { t } from "@/lib/i18n";
import type { Bot } from "@/state/store";
import { AdminOnly } from "@/components/organisms/settings/AdminOnly";
import type { useBotSettingsDerived } from "@/components/organisms/bot-panel/useBotSettingsDerived";
import { SheetPane } from "@/components/molecules/ListRows";
import { SkillsPane } from "./SkillsPane";

export function SkillsSheet({ bot, derived }: { bot: Bot; derived: ReturnType<typeof useBotSettingsDerived> }) {
  return (
    <SheetPane data-panel-modal="skills" title={t("botPanel.ui.botSettingsSimpleSkills")}>
      <AdminOnly><SkillsPane bot={bot} derived={derived} /></AdminOnly>
    </SheetPane>
  );
}
