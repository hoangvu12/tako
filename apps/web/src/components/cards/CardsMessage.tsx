import { openExternalLink } from "@/lib/app-links";
import { useStoreRef } from "@/state/store-ref";
import type { ChatCard } from "../../../../../packages/shared/cards";
import { ChatCardView } from ".";
import type { CardItem } from "./view";

export function CardsMessage({ botId, threadId, messageId, card }: { botId: string; threadId?: string; messageId: string; card: ChatCard }) {
  const store = useStoreRef();
  const openItem = ({ id, name, url }: CardItem) => {
    if (threadId && store.state().rightSide) store.dispatch({ type: "openTab", tab: { kind: "card", botId, threadId, messageId, itemId: id, name } });
    else void openExternalLink(url);
  };
  return <ChatCardView card={card} openItem={openItem} sendAsPerson={(text) => store.dispatch({ type: "send", botId, threadId, text })} />;
}
