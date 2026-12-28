import { t } from "@/lib/i18n";
import { useStore, type Bot } from "@/state/store";
import { Button } from "@/components/atoms/Button";
import { PanelEmpty } from "@/components/molecules/rows";

export function NoComputerHere({ bot }: { bot: Pick<Bot, "name"> }) {
  const { dispatch } = useStore();
  return (
    <div data-panel-empty="no-computer" className="flex flex-col items-center pb-4">
      <PanelEmpty>{t("botPanel.computer.noneHere", { name: bot.name })}</PanelEmpty>
      <Button data-panel-action="choose-computer" onClick={() => dispatch({ type: "toggleAppSettings", open: true, section: "computer" })}>
        {t("botPanel.computer.choose")}
      </Button>
    </div>
  );
}
