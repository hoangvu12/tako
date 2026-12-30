import { memo, useState } from "react";

import { Problem } from "@/components/molecules/Problem";
import { Play } from "@/icons";
import type { SentThing } from "../../../../../../packages/shared/sent-things";
import { nameOf } from "./library-words";
import { ThingFace } from "./ThingFace";
import { ThingMenu } from "./ThingMenu";
import { useThing, type Shelf } from "./use-thing";

export const ThingTile = memo(function ThingTile({ thing, shelf, pinProblem, pictureSrc }: { thing: SentThing; shelf: Shelf; pinProblem?: string; pictureSrc?: string }) {
  const used = useThing(thing, shelf, { pinProblem, pictureSrc });
  const [length, setLength] = useState("");
  return (
    <div className="min-w-0">
      <ThingMenu
        thing={thing} pictureSrc={pictureSrc} used={used} botName={shelf.bot.name}
        className="group relative"
        face="relative block aspect-square w-full overflow-hidden rounded-lg"
        moreAt="end-1 top-1 bg-black/55 text-white hover:bg-black/70"
      >
        <span className="sr-only">{nameOf(thing)}</span>
        <ThingFace thing={thing} pictureSrc={pictureSrc} className="size-full" onLength={setLength} />
        {thing.kind === "video" && (
          <span className="absolute bottom-1.5 start-1.5 flex h-[18px] items-center gap-1 rounded-full bg-black/60 px-1.5 text-small tabular-nums text-white">
            <Play size={8} fill="currentColor" />{length}
          </span>
        )}
      </ThingMenu>
      <Problem at="inline">{used.problem}</Problem>
      {used.window}
    </div>
  );
});
