import { t } from "@/lib/i18n";
import type { Bot } from "@/state/store";
import { AdminOnly } from "@/components/organisms/settings/AdminOnly";
import type { useBotSettingsDerived } from "@/components/organisms/bot-panel/useBotSettingsDerived";
import { SheetPane } from "@/components/molecules/SheetPane";
import { useSubPage } from "@/components/molecules/sub-page";
import { SkillChangesPage, skillOfChangesPage } from "./SkillChangesPage";
import { SkillsPane } from "./SkillsPane";

function SkillsPages({ bot, derived }: { bot: Bot; derived: ReturnType<typeof useBotSettingsDerived> }) {
  const changesOf = skillOfChangesPage(useSubPage().at);
  return changesOf ? <SkillChangesPage bot={bot} name={changesOf} /> : <SkillsPane bot={bot} derived={derived} />;
}

export function SkillsSheet({ bot, derived }: { bot: Bot; derived: ReturnType<typeof useBotSettingsDerived> }) {
  return (
    <SheetPane data-panel-modal="skills" title={t("botPanel.ui.botSettingsSimpleSkills")}>
      <AdminOnly><SkillsPages bot={bot} derived={derived} /></AdminOnly>
    </SheetPane>
  );
}
