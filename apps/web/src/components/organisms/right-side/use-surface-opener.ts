import { useComputerInUse } from "@/state/server-data/computer-in-use";
import { t } from "@/lib/i18n";
import { hasOwnComputer } from "@/lib/place";
import { tabOfWork } from "@/state/right-side";
import { useStore, type Bot } from "@/state/store";

export interface SurfaceOpener { label: string; open: () => void }

export function useSurfaceOpener(bot: Bot) {
  const { state, dispatch } = useStore();
  const using = useComputerInUse(bot);
  const side = state.rightSide;
  if (!side) return null;
  return (surface: "browser" | "computer"): SurfaceOpener | undefined => {
    if (using) return {
      label: using.watch === "tab" ? t("chat.openBrowser", { name: bot.name }) : t("chat.openComputer", { name: using.name }),
      open: () => dispatch({ type: "openTab", tab: tabOfWork(side, bot.id) }),
    };
    if (surface === "browser") return {
      label: t("chat.openBrowser", { name: bot.name }),
      open: () => dispatch({ type: "openTab", tab: { kind: "browser", botId: bot.id } }),
    };
    if (hasOwnComputer(bot, state.config)) return {
      label: t("chat.openComputer", { name: bot.name }),
      open: () => dispatch({ type: "openTab", tab: { kind: "computer", botId: bot.id, wake: true } }),
    };
  };
}
