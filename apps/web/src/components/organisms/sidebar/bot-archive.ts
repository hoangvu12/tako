import { say, takeToastBack, type ToastTone } from "@/components/molecules/Toasts";
import { t } from "@/lib/i18n";
import { api, openBot, type Action, type Bot } from "@/state/store";
import { friendlyError } from "@/lib/plain-error";

const BOT_TOAST = "bot";

export const sayAboutBots = (text: string, tone?: ToastTone): void => say(text, { kind: BOT_TOAST, tone });

async function bringBack(bot: Pick<Bot, "id" | "name">, dispatch: (action: Action) => void): Promise<void> {
  try {
    const response = await api(`/api/bots/${bot.id}`, { method: "PATCH", body: JSON.stringify({ hidden: false }) });
    dispatch({ type: "botPatched", bot: response.bot });
    openBot(dispatch, response.bot);
    sayAboutBots(t("sidebar.archived.restored", { name: bot.name }));
  } catch (cause) {
    sayAboutBots(friendlyError(cause), "error");
  }
}

export function archivableChief(bots: readonly Bot[], id: string): Bot | undefined {
  const active = bots.filter((candidate) => !candidate.hidden);
  return active.length > 1 ? active.find((candidate) => candidate.id === id && candidate.chiefOfStaff && !candidate.defaultBot) : undefined;
}

export async function archiveBotWithNotice(bot: Bot, context: {
  bots: readonly Bot[];
  selectedId: string | null;
  dispatch: (action: Action) => void;
}): Promise<void> {
  const { dispatch } = context;
  const activeBots = context.bots.filter((candidate) => !candidate.hidden);
  takeToastBack(BOT_TOAST);
  try {
    const response = await api(`/api/bots/${bot.id}`, {
      method: "PATCH",
      body: JSON.stringify({ hidden: true, ...(bot.chiefOfStaff ? { chiefOfStaff: false } : {}) }),
    });
    dispatch({ type: "botPatched", bot: response.bot });
    if (context.selectedId === bot.id) {
      const next = activeBots.find((candidate) => candidate.id !== bot.id);
      if (next) openBot(dispatch, next);
    }
    say(t("sidebar.bot.archived", { name: bot.name }), { kind: BOT_TOAST, action: { label: t("common.undo"), onPress: () => bringBack(bot, dispatch) } });
  } catch (cause) {
    sayAboutBots(friendlyError(cause), "error");
  }
}
