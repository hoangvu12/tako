import { t } from "@/lib/i18n";
import { useMessage } from "@/lib/quoted-messages";
import { transcriptOwners } from "@/state/side-thread";
import { useStore } from "@/state/store";
import { ChatCardDetail } from "../cards";
import { Gone } from "./Gone";
import type { TabOf } from "./tab-kinds";

export function CardTab({ tab: { botId, threadId, messageId, itemId } }: { tab: TabOf<"card"> }) {
  const { state, dispatch } = useStore();
  const loaded = transcriptOwners(state).find((bot) => bot.threadId === threadId)?.messages.find(({ id }) => id === messageId);
  const message = useMessage(threadId, messageId, loaded);
  if (message === null) return <Gone>{t("cards.gone")}</Gone>;
  return (
    <div data-card-tab className="flex min-w-0 flex-1 flex-col overflow-y-auto px-4 pb-4 pt-1">
      {message?.cards && <ChatCardDetail card={message.cards} itemId={itemId} sendAsPerson={(text) => dispatch({ type: "send", botId, threadId, text })} />}
    </div>
  );
}
