import type { ReactNode } from "react";

import { cn } from "@/lib/cn";
import type { ReplyBlock } from "@/lib/formatted-reply";
import { joinedCorners, SIMPLE_BOT_BUBBLE, SIMPLE_BUBBLE_MAX, type BubbleJoin } from "./chat-bubble";

export const pullGap = (blocks: readonly ReplyBlock[], index: number): string | false =>
  index > 0 && (blocks[index]!.kind === "pull" || blocks[index - 1]!.kind === "pull") && "mt-2";

export const pullEdges = (blocks: readonly ReplyBlock[], join: BubbleJoin | undefined): string =>
  cn(join?.above && blocks[0]!.kind === "pull" && "pt-2", join?.below && blocks.at(-1)!.kind === "pull" && "pb-2");

export function ReplyBlocks({ blocks, join, tray, render, chips }: {
  blocks: readonly ReplyBlock[];
  join?: BubbleJoin;
  tray?: ReactNode;
  render: (block: ReplyBlock) => ReactNode;
  chips?: ReactNode;
}) {
  const last = blocks.length - 1;
  let chipsAt = -1;
  if (chips) for (let index = last; index >= 0 && chipsAt < 0; index--) if (blocks[index]!.kind !== "table") chipsAt = index;
  return (
    <div data-reply-blocks className={cn("flex w-full flex-col items-start gap-1", pullEdges(blocks, join), chipsAt === 0 && "pt-[26px]")}>
      {blocks.map((block, index) => {
        const reacted = index === chipsAt;
        const above = cn(pullGap(blocks, index), reacted && index > 0 && "mt-[26px]");
        const body = block.kind === "table"
          ? <div key={index} data-reply-table className="my-2 w-full first:mt-0 last:mb-0">{render(block)}</div>
          : block.kind === "pull"
          ? <div key={index} data-pull-request="" className={cn("relative w-full [--chat-bubble-max:420px]", SIMPLE_BUBBLE_MAX, above)}>{render(block)}{reacted && chips}</div>
          : (
            <div key={index} data-chat-bubble="simple" data-reacted={reacted ? "" : undefined} className={cn("w-fit", SIMPLE_BUBBLE_MAX, SIMPLE_BOT_BUBBLE, above,
              joinedCorners("start", { above: index === 0 && Boolean(join?.above), below: index === last && Boolean(join?.below) }))}>
              {render(block)}
              {reacted && chips}
            </div>
          );
        return index === 0 && tray ? <div key={index} className="flex w-full items-center gap-1.5">{body}{tray}</div> : body;
      })}
    </div>
  );
}
