import { t } from "@/lib/i18n";
import { useMessage } from "@/state/server-data/quoted-messages";
import { transcriptOwners } from "@/state/side-thread";
import { useStore } from "@/state/store";
import { Button } from "@/components/atoms/Button";
import { ChatCardDetail } from "@/components/organisms/found-cards";
import { useSendAsPerson } from "@/components/organisms/found-cards/use-send-as-person";
import { Gone } from "@/components/molecules/EmptyNote";
import type { TabOf } from "./tab-kinds";

export function CardTab({ tab: { botId, threadId, messageId, itemId } }: { tab: TabOf<"card"> }) {
  const { state } = useStore();
  const sendAsPerson = useSendAsPerson(botId, threadId);
  const loaded = transcriptOwners(state).find((bot) => bot.threadId === threadId)?.messages.find(({ id }) => id === messageId);
  const { message, readAgain } = useMessage(threadId, messageId, loaded);
  if (message === "gone") return <Gone>{t("cards.gone")}</Gone>;
  if (message === "failed" || (message && !message.cards)) {
    return (
      <div role="alert" className="m-auto flex flex-col items-center gap-3 px-6 text-center text-[13px] leading-[18px] text-ink-secondary">
        <p>{t("cards.notLoaded")}</p>
        <Button onClick={readAgain}>{t("common.tryAgain")}</Button>
      </div>
    );
  }
  return (
    <div data-card-tab className="flex min-w-0 flex-1 flex-col overflow-y-auto px-4 pb-4 pt-1">
      {message?.cards && <ChatCardDetail card={message.cards} itemId={itemId} sendAsPerson={sendAsPerson} />}
    </div>
  );
}
