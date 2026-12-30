import { memo } from "react";
import { Problem } from "@/components/molecules/Problem";
import { SiteIcon } from "@/components/organisms/found-cards/SiteIcon";
import { siteOf } from "../../../../../../packages/shared/cards/card";
import type { SentThing } from "../../../../../../packages/shared/sent-things";
import { Found } from "./Found";
import { nameOf, secondLine } from "./library-words";
import { ThingFace } from "./ThingFace";
import { ThingMenu } from "./ThingMenu";
import { useLinkPage } from "./use-link-page";
import { useThing, type Shelf } from "./use-thing";

export const LinkCard = memo(function LinkCard({ thing, shelf, age, pinProblem }: { thing: SentThing & { kind: "link" }; shelf: Shelf; age: string; pinProblem?: string }) {
  const { place, shown, page } = useLinkPage(thing), { bot, words } = shelf;
  const used = useThing(shown, shelf, { pinProblem });
  return (
    <div ref={place} className="min-w-0">
      <ThingMenu
        thing={shown} page={page} used={used} botName={bot.name}
        className="group relative"
        face="flex w-full min-w-0 items-stretch gap-3 overflow-hidden rounded-tile border-[0.5px] border-edge bg-composer pe-3 text-start transition-colors duration-100 ready:hover:bg-card-fill max-sm:border-transparent max-sm:bg-(--row-fill,var(--color-composer))"
        moreAt="bottom-1.5 end-1.5 text-ink-secondary hover:bg-fill hover:text-ink aria-expanded:bg-fill aria-expanded:text-ink"
      >
        <ThingFace thing={shown} page={page} className="h-[84px] w-24" />
        <span className="flex min-w-0 flex-1 flex-col py-2.5">
          <span dir="auto" className="line-clamp-2 text-label font-medium text-ink wrap-anywhere max-sm:text-lead max-sm:leading-5"><Found name={nameOf(shown)} words={words} /></span>
          <span className="mt-auto flex min-w-0 items-center gap-1.5 text-label text-ink-secondary">
            <SiteIcon site={siteOf(thing.url)} size={14} className="rounded-sm" />
            <span className="min-w-0 flex-1 truncate">{secondLine(shown, bot.name)}</span>
            <span className="shrink-0 tabular-nums text-ink-tertiary group-hover:opacity-0 group-menu-open:opacity-0 touch:opacity-100!">{age}</span>
          </span>
        </span>
      </ThingMenu>
      <Problem at="row">{used.problem}</Problem>
    </div>
  );
});
