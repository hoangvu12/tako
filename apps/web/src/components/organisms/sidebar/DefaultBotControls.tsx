import type { ReactNode } from "react";

import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { useStore, type Action, type Bot } from "@/state/store";

/** Hiding Tako is the Settings switch turned off: one place says whether it is in the sidebar. */
export function showDefaultBot(dispatch: (action: Action) => void, bot: Pick<Bot, "id" | "name">, shown: boolean): void {
  dispatch({ type: "updateBot", botId: bot.id, patch: { sidebarHidden: !shown } });
  if (!shown) dispatch({ type: "notice", notice: { kind: "note", botName: null, text: t("defaultBot.hidden", { name: bot.name }) } });
}

export function HideDefaultBotItem({ bot, onDone, className, icon, labelClassName }: { bot: Bot; onDone: () => void; className: string; icon: ReactNode; labelClassName: string }) {
  const { dispatch } = useStore();
  return (
    <button
      type="button"
      role="menuitem"
      data-default-bot-hide=""
      onClick={() => { showDefaultBot(dispatch, bot, false); onDone(); }}
      title={t("defaultBot.hideHint")}
      className={cn("text-ink hover:bg-menu-hover", className)}
    >
      {icon}
      <span className={labelClassName}>{t("defaultBot.hide")}</span>
    </button>
  );
}
