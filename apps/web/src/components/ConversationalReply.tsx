import { useEffect, useMemo, useRef, type ReactNode } from "react";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { cutPullRequests, type ProseBlock, type PullBlock } from "@/lib/formatted-reply";
import { splitConversationalReply } from "../../../../packages/shared/reply-style";
import { joinedCorners, SIMPLE_BOT_BUBBLE, type BubbleJoin } from "./chat-bubble";
import { pullEdges, pullGap } from "./ReplyBlocks";

type Segment = ProseBlock | PullBlock;

export { isConversational } from "../../../../packages/shared/reply-style";

/** A reply that arrives while its thread is open plays its parts in; parts already shown never replay. */
export function useReplySegments(show: boolean, text: string, cards: ReadonlySet<string>): { segments: Segment[]; firstNew: number } {
  const segments = useMemo(() => (show ? splitConversationalReply(text).flatMap((part) => cutPullRequests(part, cards)) : []), [show, text, cards]);
  // a message that arrives whole rises as one row; only parts added to it later rise on their own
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
  segments: readonly Segment[];
  firstNew: number;
  renderSegment: (segment: Segment) => ReactNode;
  /** Each part is a full bot bubble, joined to its neighbours as one group: whether the reply's first and last parts meet the bubbles around the message. */
  join?: BubbleJoin;
}) {
  return (
    <div data-conversational-reply className={cn("flex w-full flex-col items-start gap-1", pullEdges(segments, join))}>
      {segments.map((segment, index) => segment.kind === "pull" ? (
        <div key={index} data-pull-request="" className={cn("w-full", pullGap(segments, index), index >= firstNew && "reply-bubble-in")}>{renderSegment(segment)}</div>
      ) : (
        <div
          key={index}
          data-chat-bubble="simple"
          data-reply-segment
          dir="auto"
          className={cn(
            SIMPLE_BOT_BUBBLE, "w-fit max-w-full [overflow-wrap:anywhere]", pullGap(segments, index),
            joinedCorners("start", { above: index > 0 || Boolean(join?.above), below: index < segments.length - 1 ? segments[index + 1]!.kind === "prose" : Boolean(join?.below) }),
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
