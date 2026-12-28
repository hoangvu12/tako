import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
import { isSettledRow } from "@/lib/stop-turn";
import { OWN_ENTRANCE } from "@/hooks/use-arrival-flow";
import { formatTime, type Message } from "@/state/store";
import { SIMPLE_STACKED } from "./chat-bubble";
import { MESSAGE_ROW } from "./MessageActions";
import type { BubbleEntrance } from "./use-bubble-entrance";

export const landedSince = (message: Message, openedAt: number): boolean => message.at > openedAt && !isSettledRow(message.id);

export function MessageFrame({ message, side, isFresh, entrance, joinsAbove, leavesRoomForReactions, above, bubble, below, after }: {
  message: Message;
  side: "start" | "end";
  isFresh: boolean;
  entrance: BubbleEntrance;
  joinsAbove: boolean;
  leavesRoomForReactions: boolean;
  above?: ReactNode;
  bubble: ReactNode;
  below?: ReactNode;
  after?: ReactNode;
}) {
  const sentAt = new Date(message.at);
  return (
    <div
      {...{ [MESSAGE_ROW]: "", ...(entrance ? { [OWN_ENTRANCE]: "" } : {}) }}
      data-sent-at={message.at || undefined}
      data-arrival={isFresh ? side : undefined}
      className={cn("group relative flex w-full flex-col", leavesRoomForReactions && "pt-[26px]", side === "end" ? "items-end" : "items-start", joinsAbove && SIMPLE_STACKED)}
    >
      {above}
      <div data-own-row={side === "end" ? "" : undefined} className={cn("flex w-full items-center gap-1.5", side === "end" ? "justify-end" : "justify-start")}>
        {bubble}
      </div>
      {below}
      <time dateTime={sentAt.toISOString()} className="chat-row-ts" aria-label={sentAt.toLocaleTimeString()}>{formatTime(message.at)}</time>
      {after}
    </div>
  );
}
