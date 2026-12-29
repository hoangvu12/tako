import { useEffect, useMemo, useRef, type ReactNode } from "react";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { cutCards, type SaidBlock } from "../../../../../../packages/shared/formatted-reply";
import { splitConversationalReply } from "../../../../../../packages/shared/reply-style";
import { joinedCorners, SIMPLE_BOT_BUBBLE, type BubbleJoin } from "./chat-bubble";
import { cardEdges, cardGap } from "./ReplyBlocks";

export { isConversational } from "../../../../../../packages/shared/reply-style";

export function useReplySegments(show: boolean, text: string, cards: ReadonlySet<string>): { segments: SaidBlock[]; firstNew: number } {
  const segments = useMemo(() => (show ? splitConversationalReply(text).flatMap((part) => cutCards(part, cards, text)) : []), [show, text, cards]);
  const shown = useRef(segments.length);
  const firstNew = shown.current;
  useEffect(() => {
    shown.current = Math.max(shown.current, segments.length);
  }, [segments.length]);
  return { segments, firstNew };
}

export function useThreadOpenedAt(threadId: string): number {
  const opened = useRef({ threadId, at: Date.now() });
  if (opened.current.threadId !== threadId) opened.current = { threadId, at: Date.now() };
  return opened.current.at;
}

export function ConversationalReply({ segments, firstNew, renderSegment, join }: {
  segments: readonly SaidBlock[];
  firstNew: number;
  renderSegment: (segment: SaidBlock) => ReactNode;
  join?: BubbleJoin;
}) {
  return (
    <div data-conversational-reply className={cn("flex w-full flex-col items-start gap-1", cardEdges(segments, join))}>
      {segments.map((segment, index) => segment.kind === "pull" ? (
        <div key={index} data-pull-request="" className={cn("w-full", cardGap(segments, index), index >= firstNew && "reply-bubble-in")}>{renderSegment(segment)}</div>
      ) : (
        <div
          key={index}
          data-chat-bubble="simple"
          data-reply-segment
          dir="auto"
          className={cn(
            SIMPLE_BOT_BUBBLE, "w-fit max-w-full [overflow-wrap:anywhere]", cardGap(segments, index),
            joinedCorners({ above: index > 0 || Boolean(join?.above), below: index < segments.length - 1 ? segments[index + 1]!.kind === "prose" : Boolean(join?.below) }),
            index >= firstNew && "reply-bubble-in",
          )}
        >
          {renderSegment(segment)}
        </div>
      ))}
    </div>
  );
}

export function QuickModelNote({ model }: { model: string }) {
  return <div data-quick-model className="mt-1 text-[11px] text-ink-tertiary">{t("chat.quickModel", { model })}</div>;
}
