import { links, pageOf, type LinksCard } from "../../../packages/shared/cards/links.ts";
import type { LinkPreviews } from "../link-preview/service.ts";
import { linkPreviews } from "../routes/link-preview.ts";
import { cardFilledByApp, type CardMaker } from "./maker.ts";

export const LEAVE_PAGE_TO_APP_AFTER_MS = 2_000;

export function linksMakerFrom(previews: () => LinkPreviews): CardMaker<LinksCard> {
  return cardFilledByApp(links, async (card) => {
    let giveUp: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<null>((resolve) => { giveUp = setTimeout(resolve, LEAVE_PAGE_TO_APP_AFTER_MS, null); });
    const pages = await Promise.all(card.links.map(({ url }) => Promise.race([previews().get(url), late])));
    clearTimeout(giveUp);
    return { ...card, links: card.links.map((link, index) => (pages[index] ? { ...link, page: pageOf(pages[index]) } : link)) };
  });
}

export const linksMaker = linksMakerFrom(linkPreviews);
