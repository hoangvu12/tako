import type { ReactNode } from "react";

import { cn } from "@/lib/cn";
import type { ReplyBlock } from "../../../../../../packages/shared/formatted-reply";
import { joinedCorners, SIMPLE_BOT_BUBBLE, SIMPLE_BUBBLE_MAX, type BubbleJoin } from "./chat-bubble";

const isCard = (block: ReplyBlock): boolean => block.kind === "pull" || block.kind === "links";

export const cardGap = (blocks: readonly ReplyBlock[], index: number): string | false =>
  index > 0 && (isCard(blocks[index]!) || isCard(blocks[index - 1]!)) && "mt-2";

export const cardEdges = (blocks: readonly ReplyBlock[], join: BubbleJoin | undefined): string =>
  cn(join?.above && isCard(blocks[0]!) && "pt-2", join?.below && isCard(blocks.at(-1)!) && "pb-2");

export function ReplyBlocks({ blocks, join, tray, render, chips }: {
  blocks: readonly ReplyBlock[];
  join?: BubbleJoin;
  tray?: ReactNode;
  render: (block: ReplyBlock) => ReactNode;
  chips?: (float: boolean) => ReactNode;
}) {
  const last = blocks.length - 1;
  const trayBeside = blocks.findIndex((block) => block.kind !== "links");
  let chipsAt = -1;
  if (chips) for (let index = last; index >= 0 && chipsAt < 0; index--) if (blocks[index]!.kind !== "table" && blocks[index]!.kind !== "links") chipsAt = index;
  const chipsBelow = chipsAt < 0 && chips?.(false), trayBelow = trayBeside < 0 && tray;
  return (
    <div data-reply-blocks className={cn("flex w-full flex-col items-start gap-1", cardEdges(blocks, join), chipsAt === 0 && "pt-[26px]")}>
      {blocks.map((block, index) => {
        const reacted = index === chipsAt;
        const above = cn(cardGap(blocks, index), reacted && index > 0 && "mt-[26px]");
        const body = block.kind === "table"
          ? <div key={index} data-reply-table className="my-2 w-full first:mt-0 last:mb-0">{render(block)}</div>
          : block.kind === "links"
          ? <div key={index} data-quotable="" className={cn("w-full min-w-0", above)}>{render(block)}</div>
          : block.kind === "pull"
          ? <div key={index} data-pull-request="" className={cn("relative w-full [--chat-bubble-max:420px]", SIMPLE_BUBBLE_MAX, above)}>{render(block)}{reacted && chips?.(true)}</div>
          : (
            <div key={index} data-chat-bubble="simple" data-reacted={reacted ? "" : undefined} className={cn("w-fit", SIMPLE_BUBBLE_MAX, SIMPLE_BOT_BUBBLE, above,
              joinedCorners({ above: index === 0 && Boolean(join?.above), below: index === last && Boolean(join?.below) }))}>
              {render(block)}
              {reacted && chips?.(true)}
            </div>
          );
        return index === trayBeside && tray ? <div key={index} className="flex w-full items-center gap-1.5">{body}{tray}</div> : body;
      })}
      {chipsBelow && <div className="mt-1 flex items-start gap-1.5">{chipsBelow}{trayBelow}</div>}
      {!chipsBelow && trayBelow && <div className="-mb-1 h-0">{trayBelow}</div>}
    </div>
  );
}
