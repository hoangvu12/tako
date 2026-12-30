import { memo, useMemo, type ReactNode } from "react";
import { DaySeparator } from "@/components/organisms/chat/DaySeparator";
import { NewMessagesDivider } from "@/components/organisms/chat/NewMessagesDivider";
import { ReplyDetails } from "@/components/organisms/advanced-turn/ReplyDetails";
import { asksPerson, OffWhileOffline } from "@/components/organisms/app-frame/OfflineDevice";
import { InboxCaption } from "@/components/organisms/inbox/InboxLine";
import { ComputerCardSlot, ComputerQuestionSlot } from "@/components/organisms/message-cards/ComputerCard";
import { optionsCardRow, settledCardGoes, whatSettledCardLeaves } from "@/components/organisms/message-cards/OptionsCardRow";
import { SetupOffer } from "@/components/organisms/message-cards/SetupOffer";
import type { ComputerCard } from "@/hooks/use-computer-card";
import { groupTranscript, type TranscriptItem } from "@/lib/activity-runs";
import { turnExtras } from "@/lib/advanced-turns";
import type { LinePlace } from "@/lib/event-of";
import { taskTitles } from "@/lib/task-titles";
import type { TranscriptLookups } from "@/lib/transcript-derivations";
import { unreadMessageIds } from "@/lib/unread-divider";
import { grokAccentText } from "@/lib/user-bubble-tone";
import type { Message } from "@/state/store";
import { BotMessages } from "./BotMessages";
import { needsStamp, simpleRowLayout } from "./chat-bubble";
import { useChatRows } from "./chat-rows-context";
import { EventRow } from "./EventRow";
import { LineBetween } from "./LineBetween";
import { MessagePart } from "./MessagePart";
import { chatAppDelivery, richRowKind } from "./RichMessageRow";
import { useLinesBetween } from "./use-lines-between";
import { WorkSteps } from "./WorkSteps";

const messagesOf = (item: TranscriptItem): readonly Message[] => item.kind === "message" ? [item.message] : item.messages;
const stableRowKey = (message: Message): string => message.sendId ? `send:${message.sendId}` : message.id;

export const MessagesList = memo(function MessagesList({
  messages,
  transcript,
  lookups,
  pinnedMessageId,
  today,
  editingId,
  lastBotTextId,
  canRetryLast,
  unreadDividerId,
  unreadDividerFading,
  onRegenerate,
  workingLineAnchorId,
  computerCardUnderId,
  cardInPlaceOf,
  cardStands,
}: Pick<ComputerCard, "computerCardUnderId" | "cardInPlaceOf" | "cardStands"> & {
  messages: Message[];
  transcript: Message[];
  lookups: TranscriptLookups;
  pinnedMessageId?: string;
  today: number;
  editingId: string | null;
  lastBotTextId: string | undefined;
  canRetryLast: boolean;
  unreadDividerId: string | null;
  unreadDividerFading: boolean;
  onRegenerate: () => void;
  workingLineAnchorId: string | null;
}) {
  const { botId, threadId, botName, botColor, bots, focus, showToolCalls, locale, bubbleStyle, shows } = useChatRows();
  const linePlace = useMemo((): LinePlace => ({ botId, titleOf: taskTitles(bots) }), [botId, bots]);
  const lines = useLinesBetween(messages, linePlace);
  const items = useMemo(() => groupTranscript(messages, { showsSteps: showToolCalls, drawsNothing: lines.drawsNothing }), [messages, locale, showToolCalls, lines]);
  const { traces, details } = useMemo(() => turnExtras(messages), [messages]);
  const unreadIds = useMemo(() => unreadMessageIds(messages, unreadDividerId), [messages, unreadDividerId]);
  const layout = useMemo(
    () => simpleRowLayout(items, { botId, showToolCalls, drawsNothing: lines.drawsNothing, isLine: lines.isLine, unreadIds, computerCardUnderId: cardStands ? computerCardUnderId : undefined }),
    [items, lines, unreadIds, showToolCalls, botId, cardStands, computerCardUnderId],
  );
  const deliveries = useMemo(() => {
    const said = items.map((item) => item.kind === "message" ? chatAppDelivery(item.message) : null);
    const nextInGroup = (index: number) => layout.joins.findIndex((join, at) => at > index && join.above);
    return said.map((delivery, index) => delivery && layout.joins[index]?.below && delivery === said[nextInGroup(index)] ? null : delivery);
  }, [items, layout]);
  const newestMessageId = messages.at(-1)?.id;
  const newestUserMessageId = messages.findLast((message) => message.role === "user")?.id;
  const focusedId = focus && !focus.consumed ? focus.messageId : null;

  const textOf = (message: Message, index: number) => {
    const kind = richRowKind(message);
    if (kind === "options") {
      return message.card && settledCardGoes(message) ? whatSettledCardLeaves(message, threadId)
        : optionsCardRow({ message, transcript, botId, botName, botColor, threadId, asker: bots.find((bot) => bot.id === botId) });
    }
    return (
      <MessagePart
        message={message}
        loadsPicturesAtOnce={message.id === newestMessageId || message.id === newestUserMessageId}
        joinAbove={layout.joins[index]!.above}
        joinBelow={layout.joins[index]!.below || message.id === workingLineAnchorId}
        delivery={deliveries[index]}
        editing={editingId === message.id}
        pinned={message.id === pinnedMessageId}
        onRegenerate={message.id === lastBotTextId && !message.automation ? onRegenerate : undefined}
        replyTarget={lookups.replyTarget(message)}
      />
    );
  };
  const lineOf = (message: Message) => (
    <LineBetween message={message} place={linePlace} pinned={message.id === pinnedMessageId} forceOpen={message.id === focusedId}
      onRetry={message.tool?.partial && message.id === lookups.retryableId && canRetryLast ? onRegenerate : undefined} />
  );
  const rowOf = (message: Message, index: number): ReactNode => {
    if (lines.drawsNothing.has(message.id)) return null;
    const run = lines.runFrom(message);
    if (run) {
      return (
        <EventRow line={run.line} botId={botId} forceOpen={run.rows.some(({ id }) => id === focusedId)} data-line-of={message.id}
          behind={run.line.icon?.kind === "bot" ? <BotMessages messages={run.rows} />
            : run.rows.map((one) => <div key={one.id} className="contents" data-mid={one.id}>{lineOf(one)}</div>)} />
      );
    }
    return lines.isLine(message) ? lineOf(message) : textOf(message, index);
  };
  const askedOf = (message: Message, row: ReactNode) => {
    if (message.card?.computer) {
      const isAnswered = Boolean(message.card.answered || message.card.expired || message.card.stopped);
      return <ComputerQuestionSlot cardStands={cardStands && cardInPlaceOf === message.id} answered={isAnswered}><OffWhileOffline>{row}</OffWhileOffline></ComputerQuestionSlot>;
    }
    return asksPerson(message) ? <OffWhileOffline>{row}</OffWhileOffline> : row;
  };

  return (
    <>
      {items.map((item, index) => {
        const rows = messagesOf(item), first = rows[0]!, before = layout.stampsCompareWith[index];
        const divider = index === layout.dividerAt && (
          <NewMessagesDivider fading={unreadDividerFading} tint={bubbleStyle ? `var(--identity-${botColor})` : undefined} grokTint={grokAccentText(botColor)} />
        );
        const stamp = needsStamp(before, first) && <DaySeparator at={first.at} today={today} prev={before} next={first} />;
        const card = computerCardUnderId && rows.some(({ id }) => id === computerCardUnderId) ? <ComputerCardSlot key="computer-card" /> : null;
        const onlyWhatStandsAround = (key: string) => (divider || card) && (
          <div key={card ? computerCardUnderId : key} className="contents" data-mid={card ? computerCardUnderId : undefined}>{divider}{card}</div>
        );
        if (item.kind !== "message") {
          return (
            <div key={item.id} className="contents" data-tuck={layout.tucks[index]}>
              {divider}
              {stamp}
              <WorkSteps item={item} forceOpen={rows.some((step) => step.id === focusedId)} trace={shows.trace && item.turnId ? traces.get(item.turnId) : undefined} />
              {card}
            </div>
          );
        }
        const { message } = item;
        const row = rowOf(message, index);
        if (!row) return onlyWhatStandsAround(message.id);
        const digest = shows.model || shows.usage || shows.timing ? details.get(message.id) : undefined;
        return (
          <div key={stableRowKey(message)} className="contents" data-mid={message.id} data-tuck={layout.tucks[index]}>
            {divider}
            {stamp}
            {message.inbox && <InboxCaption message={message} />}
            {askedOf(message, row)}
            {card}
            {digest && <ReplyDetails digest={digest} model={shows.model} usage={shows.usage} timing={shows.timing} modelLabel={shows.modelLabel} />}
            {message.setupOffer && <OffWhileOffline><SetupOffer botId={botId} threadId={threadId} message={message} transcript={transcript} /></OffWhileOffline>}
          </div>
        );
      })}
    </>
  );
});
