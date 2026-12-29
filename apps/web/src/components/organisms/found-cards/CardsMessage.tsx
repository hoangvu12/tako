import { useCallback } from "react";
import { openExternalLink } from "@/lib/app-links";
import { useStore } from "@/state/store";
import { useStoreRef } from "@/state/store-ref";
import type { ChatCard } from "../../../../../../packages/shared/cards";
import { ChatCardView } from ".";
import { holdsInFold } from "./links/LinkList";
import { useSendAsPerson } from "./use-send-as-person";
import type { CardItem } from "./view";

export function CardsMessage({ botId, threadId, messageId, card }: { botId: string; threadId?: string; messageId: string; card: ChatCard }) {
  const store = useStoreRef();
  const openItem = useCallback(({ id, name, url }: CardItem): boolean => {
    if (threadId && store.state().rightSide) {
      store.dispatch({ type: "openTab", tab: { kind: "card", botId, threadId, messageId, itemId: id, name } });
      return true;
    }
    if (url) void openExternalLink(url);
    return url !== undefined;
  }, [store, botId, threadId, messageId]);
  const { bots, focusMessage } = useStore().state;
  const botColor = bots.find(({ id }) => id === botId)?.color;
  return <ChatCardView card={card} openItem={openItem} sendAsPerson={useSendAsPerson(botId, threadId)} botColor={botColor}
    showsAll={card.kind === "links" && focusMessage?.messageId === messageId && holdsInFold(card.links, focusMessage.matchText)} />;
}
