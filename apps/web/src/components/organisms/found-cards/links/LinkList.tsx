import { useMemo } from "react";
import { ChatCardView } from "@/components/organisms/found-cards";
import type { Link, LinksCard } from "../../../../../../../packages/shared/cards/links";

const nothingToOpen = () => false;

export function LinkList({ links, sentAt }: { links: Link[]; sentAt: number }) {
  const card = useMemo((): LinksCard => ({ kind: "links", v: 1, sentAt, links }), [links, sentAt]);
  return <ChatCardView card={card} openItem={nothingToOpen} />;
}
