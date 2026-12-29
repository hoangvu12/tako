import { useMemo } from "react";
import { ChatCardView } from "@/components/organisms/found-cards";
import { ROWS } from "./size";
import type { Link, LinksCard } from "../../../../../../../packages/shared/cards/links";

const nothingToOpen = () => false;

const says = ({ written, page, note, url }: Link, words: string) => [written?.title, written?.price, page?.title, note, url].some((part) => part?.toLowerCase().includes(words.toLowerCase()));

export const holdsInFold = (links: readonly Link[], words: string | undefined) => Boolean(words) && links.slice(ROWS.folded).some((link) => says(link, words!));

export function LinkList({ links, sentAt, searchedWords }: { links: Link[]; sentAt: number; searchedWords?: string }) {
  const card = useMemo((): LinksCard => ({ kind: "links", v: 1, sentAt, links }), [links, sentAt]);
  return <ChatCardView card={card} openItem={nothingToOpen} showsAll={holdsInFold(links, searchedWords)} />;
}
