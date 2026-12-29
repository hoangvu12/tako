import { OffWhileOffline } from "@/components/organisms/app-frame/OfflineDevice";
import { optionsCardRow, settledCardGoes, whatSettledCardLeaves } from "@/components/organisms/message-cards/OptionsCardRow";
import type { Message } from "@/state/store";
import { useChatRows } from "./chat-rows-context";

export function CardInTurn({ message }: { message: Message }) {
  const { threadId, botId, botName, botColor, bots } = useChatRows();
  return (
    <div data-mid={message.id} className="adv-card">
      <OffWhileOffline>
        {settledCardGoes(message) ? whatSettledCardLeaves(message, threadId)
          : optionsCardRow({ message, transcript: [], botId, botName, botColor, threadId, asker: bots.find((bot) => bot.id === botId) })}
      </OffWhileOffline>
    </div>
  );
}
