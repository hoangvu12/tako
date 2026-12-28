import { t } from "@/lib/i18n";
import { api, openBot, type Action, type Bot } from "@/state/store";
import { friendlyError } from "@/lib/plain-error";

export interface ArchiveNotice {
  error: boolean;
  text: string;
  restoreBot?: { id: string; name: string };
}

export function archivableChief(bots: readonly Bot[], id: string): Bot | undefined {
  const active = bots.filter((candidate) => !candidate.hidden);
  return active.length > 1 ? active.find((candidate) => candidate.id === id && candidate.chiefOfStaff && !candidate.defaultBot) : undefined;
}

export async function archiveBotWithNotice(bot: Bot, context: {
  bots: readonly Bot[];
  selectedId: string | null;
  dispatch: (action: Action) => void;
  notify: (notice: ArchiveNotice | null) => void;
}): Promise<void> {
  const { dispatch, notify } = context;
  const activeBots = context.bots.filter((candidate) => !candidate.hidden);
  notify(null);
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
    notify({
      error: false,
      text: t("sidebar.bot.archived", { name: bot.name }),
      restoreBot: { id: bot.id, name: bot.name },
    });
  } catch (cause) {
    notify({ error: true, text: friendlyError(cause) });
  }
}
