import { t } from "@/lib/i18n";
import type { Action, Bot } from "@/state/store";

export function showDefaultBot(dispatch: (action: Action) => void, bot: Pick<Bot, "id" | "name">, shown: boolean): void {
  dispatch({ type: "updateBot", botId: bot.id, patch: { sidebarHidden: !shown } });
  if (!shown) dispatch({ type: "notice", notice: { kind: "note", botName: null, text: t("defaultBot.hidden", { name: bot.name }) } });
}
