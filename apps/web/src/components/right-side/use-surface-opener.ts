import { writeComputerPanelView } from "@/lib/computer-panel-view";
import { t } from "@/lib/i18n";
import { useStore, type Bot } from "@/state/store";

export interface SurfaceOpener { label: string; open: () => void }

export function useSurfaceOpener(bot: Pick<Bot, "id" | "name">) {
  const { state, dispatch } = useStore();
  if (!state.rightSide) return null;
  return (surface: "browser" | "computer"): SurfaceOpener => surface === "browser" ? {
    label: t("chat.openBrowser", { name: bot.name }),
    open: () => dispatch({ type: "openTab", tab: { kind: "browser", botId: bot.id } }),
  } : {
    label: t("chat.openComputer", { name: bot.name }),
    open: () => {
      writeComputerPanelView(bot.id, "computer");
      dispatch({ type: "toggleComputer", open: true, botId: bot.id });
    },
  };
}
