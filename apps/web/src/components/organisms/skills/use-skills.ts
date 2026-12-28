import { t } from "@/lib/i18n";
import { useBotSkills } from "@/state/server-data/bot-skills";
import type { Bot } from "@/state/store";
import { usesEngineSkills } from "../../../../../../packages/shared/app-skills";
import { SKILL_WARNINGS } from "../../../../../../packages/shared/skill-md";
import { loadedLine } from "@/components/organisms/bot-panel/loaded-line";

export function useSkillsLine(bot: Bot, driverKind: string | undefined): string | undefined {
  return loadedLine(useBotSkills(bot), ({ skills }) => {
    const count = skills.filter((skill) => skill.enabled).length;
    return count ? t("botPanel.skills.on", { count }) : t(driverKind && usesEngineSkills(bot, driverKind) ? "appSkills.engine.short" : "botPanel.none");
  });
}

export function skillWarning(warning: string): string {
  const known = (Object.keys(SKILL_WARNINGS) as Array<keyof typeof SKILL_WARNINGS>).find((id) => warning.endsWith(SKILL_WARNINGS[id]));
  return known ? warning.slice(0, -SKILL_WARNINGS[known].length) + t(`appSkills.found.${known}`) : warning;
}
