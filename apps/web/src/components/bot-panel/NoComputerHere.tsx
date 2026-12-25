import { t } from "@/lib/i18n";
import { useStore, type Bot } from "@/state/store";
import { openBotSettings } from "./panel-link";
import { buttonCls, PanelEmpty } from "./rows";

export function NoComputerHere({ bot }: { bot: Pick<Bot, "id" | "name"> }) {
  const { dispatch } = useStore();
  return (
    <div data-panel-empty="no-computer" className="flex flex-col items-center pb-4">
      <PanelEmpty>{t("botPanel.computer.noneHere", { name: bot.name })}</PanelEmpty>
      <button type="button" data-panel-action="choose-computer" className={buttonCls} onClick={() => openBotSettings(dispatch, "access", { botId: bot.id })}>
        {t("botPanel.computer.choose")}
      </button>
    </div>
  );
}
