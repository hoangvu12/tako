import { t } from "@/lib/i18n";
import { useStore, type Bot } from "@/state/store";
import { Button } from "@/components/atoms/Button";
import { EmptyNote } from "@/components/molecules/EmptyNote";

export function NoComputerHere({ bot }: { bot: Pick<Bot, "name"> }) {
  const { dispatch } = useStore();
  return (
    <div data-panel-empty="no-computer" className="flex flex-col items-center pb-4">
      <EmptyNote>{t("botPanel.computer.noneHere", { name: bot.name })}</EmptyNote>
      <Button data-panel-action="choose-computer" onClick={() => dispatch({ type: "toggleAppSettings", open: true, section: "computer" })}>
        {t("botPanel.computer.choose")}
      </Button>
    </div>
  );
}
