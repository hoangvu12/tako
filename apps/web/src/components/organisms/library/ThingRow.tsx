import { memo } from "react";
import { Problem } from "@/components/molecules/Problem";
import { rowHintLineCls, rowTitleCls } from "@/components/molecules/Row";
import { SiteIcon } from "@/components/organisms/found-cards/SiteIcon";
import { cn } from "@/lib/cn";
import { siteOf } from "../../../../../../packages/shared/cards/card";
import type { SentThing } from "../../../../../../packages/shared/sent-things";
import { Found } from "./Found";
import { nameOf, secondLine } from "./library-words";
import { PlaySign, ThingFace } from "./ThingFace";
import { ThingMenu } from "./ThingMenu";
import { useLinkPage } from "./use-link-page";
import { useThing, type Shelf } from "./use-thing";

export const ThingRow = memo(function ThingRow({ thing, shelf, age, pinProblem, pictureSrc }: { thing: SentThing; shelf: Shelf; age: string; pinProblem?: string; pictureSrc?: string }) {
  const { place, shown, page } = useLinkPage(thing), { bot, words } = shelf;
  const used = useThing(shown, shelf, { pinProblem, pictureSrc });
  return (
    <div ref={place} className="min-w-0">
      <ThingMenu
        thing={shown} page={page} pictureSrc={pictureSrc} used={used} botName={bot.name}
        className="group relative rounded-lg transition-colors duration-100 hover:bg-ink/[0.06] has-aria-expanded:bg-ink/[0.06]"
        face="flex w-full min-w-0 items-center gap-2.5 rounded-lg px-2 py-1.5 text-start"
        moreAt="end-1 top-1/2 -translate-y-1/2 text-ink-secondary hover:bg-fill hover:text-ink aria-expanded:bg-fill aria-expanded:text-ink"
      >
        <span className="relative">
          <ThingFace thing={shown} page={page} pictureSrc={pictureSrc} isFolder={used.isFolder} className="size-10 rounded-lg" />
          {thing.kind === "video" && thing.stored && <span className="absolute inset-0 overflow-hidden rounded-lg"><PlaySign /></span>}
        </span>
        <span className="flex min-w-0 flex-1 flex-col">
          <span dir="auto" className={cn(rowTitleCls, "truncate max-sm:text-lead max-sm:leading-5")}><Found name={nameOf(shown)} words={words} /></span>
          <span className={cn(rowHintLineCls, thing.kind === "link" && "flex items-center gap-1.5")}>
            {thing.kind === "link" && <SiteIcon site={siteOf(thing.url)} size={14} className="rounded-sm" />}
            <span className="min-w-0 truncate">{secondLine(shown, bot.name)}</span>
          </span>
        </span>
        <span className="shrink-0 group-hover:opacity-0 group-menu-open:opacity-0 touch:opacity-100!">
          <span className="text-label tabular-nums text-ink-tertiary">{age}</span>
        </span>
      </ThingMenu>
      <Problem at="row">{used.problem}</Problem>
      {used.window}
    </div>
  );
});
