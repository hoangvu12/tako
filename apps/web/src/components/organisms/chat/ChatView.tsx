import { useCallback, useMemo, useRef } from "react";
import { GlassScrollFrame } from "@/components/molecules/GlassScrollFrame";
import { ConversationImageViewer } from "@/components/organisms/attachments/MessageImages";
import { ComputerCardContext } from "@/components/organisms/message-cards/ComputerCard";
import { PictureMarking } from "@/components/organisms/picture-viewer/PictureMarking";
import { useSurfaceOpener } from "@/components/organisms/right-side/use-surface-opener";
import { CallOnMessageBox } from "@/components/organisms/voice/call/places";
import { useChatSwitchMotion } from "@/hooks/use-chat-switch-motion";
import { useComputerCard } from "@/hooks/use-computer-card";
import { LiveToolsContext, useLiveToolIds } from "@/hooks/use-live-tool-ids";
import { useTranscriptViewport } from "@/hooks/use-transcript-viewport";
import { useUnreadDivider } from "@/hooks/use-unread-divider";
import { statusActivity } from "@/lib/activity-runs";
import { browserPartFor } from "@/lib/browser-part";
import { threadParent } from "@/lib/child-threads";
import { useComposerDockPad } from "@/lib/composer-dock";
import { useReplyDraft } from "@/lib/drafts";
import { advancedFeature, showToolCallsEnabled } from "@/lib/feature-flags";
import { t } from "@/lib/i18n";
import { effectivePlace } from "@/lib/place";
import { mayTakeOver, useRescueGrace } from "@/lib/rescue-grace";
import { phoneApp } from "@/lib/store-app";
import { answeringModel } from "@/lib/thread-backup";
import { localDay } from "@/lib/transcript-derivations";
import { tailWindowStart } from "@/lib/transcript-window";
import { currentTaskBot, shownTranscript, useStore, type Bot, type Message } from "@/state/store";
import { codexUsageLimitReached } from "../../../../../../packages/shared/codex-usage-limit";
import { BrowserPartLine } from "./BrowserPartLine";
import { ChatDock, PillsAboveComposer } from "./ChatDock";
import { EmptyChat } from "./ChatEmptyState";
import { ChatHead } from "./ChatHead";
import { ChatLanguageContext } from "./chat-language";
import { ChatRowsContext } from "./chat-rows-context";
import { useTimestampPeek } from "./chat-timestamp-peek";
import { ChatTranscript, EarlierRows, FailedReply, LaterRows, PillClearance, TurnStatus } from "./ChatTranscript";
import { ComposerNotices } from "./ComposerNotices";
import { FoldedNoticesContext, foldedNoticeIds, useTrailingRows, type TrailingRows } from "./FailedReplyCard";
import { hiddenChatRow } from "./hidden-chat-row";
import { ChatBusy } from "./MessageActions";
import { MessagesList } from "./MessagesList";
import { OpenBotContext } from "./open-bot-context";
import { ThreadLinkMenu } from "./ThreadLinkMenu";
import { AboveScreenContext, useRowsAboveScreen } from "./rows-above-screen";
import { TranscriptAnnouncer } from "./TranscriptAnnouncer";
import { useChatMessages } from "./use-chat-messages";
import { useChatRowsValue } from "./use-chat-rows-value";
import { useFindBar } from "./use-find-bar";
import { useFirstPaintRows } from "./use-first-paint-rows";
import { useLatestAsks } from "./use-latest-asks";
import { useOwnBubbleStyle } from "./use-own-bubble-style";
import { usePageInHiddenStart } from "./use-page-in-hidden-start";
import { useSameWhile } from "./use-same-while";
import { useSteadyHandler } from "./use-steady-handler";
import { useTurnLine } from "./use-turn-line";

const sameIds = (before: ReadonlySet<string>, after: ReadonlySet<string>) => before.size === after.size && [...before].every((id) => after.has(id));

function useFoldedNotices(messages: readonly Message[], trailing: TrailingRows | null, turnBusy: boolean): ReadonlySet<string> {
  const folded = useMemo(() => {
    const ids = new Set(foldedNoticeIds(trailing));
    if (!turnBusy) return ids;
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      const message = messages[i]!;
      if (message.role === "user") break;
      if (statusActivity(message)?.kind === "notice" && !message.tool?.rescue) ids.add(message.id);
    }
    return ids;
  }, [trailing, turnBusy, messages]);
  return useSameWhile<ReadonlySet<string>>(folded, sameIds);
}

export function ChatView({ bot: profile, besideTheChat = false, onComputer }: { bot: Bot; besideTheChat?: boolean; onComputer?: () => void }) {
  const bot = useMemo(() => shownTranscript(currentTaskBot(profile)), [profile]);
  const { id: botId, threadId } = bot;
  const { state, dispatch } = useStore();
  const root = useRef<HTMLElement>(null);
  const dockRef = useRef<HTMLDivElement>(null);
  const dock = useComposerDockPad(dockRef, () => scrollRef.current);
  const [findOpen, closeFind] = useFindBar(threadId, root);
  const { selectReply, ...reply } = useReplyDraft(threadId, `bot:${botId}:${threadId}`, bot.messages);

  const task = bot.tasks?.find((candidate) => candidate.threadId === threadId), subagent = task?.subagent;
  const busy = Boolean(bot.busy) || subagent?.status === "running";
  const canWrite = !subagent && !bot.deviceOffline;
  const isHelperThread = Boolean(task && threadParent(task)) && threadId !== bot.mainThreadId;
  const showToolCalls = showToolCallsEnabled(state.config) || (isHelperThread && advancedFeature(state.config, "threadSteps"));
  const loading = profile.transcriptLoaded === false;

  const { messages, lookups, stopCut, typing, hasMore } = useChatMessages(bot);
  const bubbleStyle = useOwnBubbleStyle(bot.color);
  const { rows, editingId, focus } = useChatRowsValue({ bot, showToolCalls, canWrite, bubbleStyle, onReply: selectReply });
  const liveTools = useLiveToolIds(messages, { busy, turnStartedAt: bot.turnStartedAt ?? (subagent ? task?.createdAt : undefined) });
  const { lastTyped, editableId, askAgain, canAskAgain, routine } = useLatestAsks(bot, messages);
  const editLast = useSteadyHandler(() => { if (editableId) rows.onStartEdit(editableId); });

  const isVisibleRow = useCallback((message: Message) => !hiddenChatRow(message, botId, showToolCalls), [botId, showToolCalls]);
  const latestVisibleIndex = useMemo(() => messages.findLastIndex(isVisibleRow), [messages, isVisibleRow]);
  const view = useTranscriptViewport({ ownerId: botId, threadId, messages, busy: bot.busy, endPad: dock.pad, hasMore, isVisible: isVisibleRow });
  const { scrollRef, transcriptKey, following, windowedMessages, hiddenCount, laterCount, olderPending } = view;
  const jumpToLatest = useSteadyHandler(view.jumpToLatest);
  useTimestampPeek(scrollRef);
  useChatSwitchMotion(scrollRef, `${botId}:${threadId ?? ""}`);
  const isGoingToRow = Boolean(focus && !focus.consumed);
  usePageInHiddenStart({ bot, chatKey: transcriptKey, showsRows: latestVisibleIndex >= 0, hasMore, olderPending, waits: !following || isGoingToRow || loading || Boolean(bot.transcriptStale) });
  const unread = useUnreadDivider({ threadId, messages, following });
  const newestShownIsOlder = following && latestVisibleIndex >= 0 && latestVisibleIndex < tailWindowStart(messages.length);
  const painted = useFirstPaintRows(transcriptKey, windowedMessages, newestShownIsOlder || isGoingToRow || laterCount > 0 || unread.messageId !== null, scrollRef, following && unread.messageId === null);
  const rowsAboveScreen = useRowsAboveScreen({ chatKey: transcriptKey, rows: painted, scrollRef, isElsewhere: isGoingToRow || laterCount > 0 });

  const surfaceOpener = useSurfaceOpener(bot);
  const { work, ...cardPlace } = useComputerCard(bot, messages, besideTheChat ? () => undefined : surfaceOpener ?? (() => onComputer && { label: t("mobile.chat.computer"), open: onComputer }));
  const cardRowId = cardPlace.cardInPlaceOf ?? cardPlace.computerCardUnderId;
  const turnLine = useTurnLine({
    bot, messages, windowed: windowedMessages, lastTyped, showsRows: latestVisibleIndex >= 0, showToolCalls, busy, stopCut, typing, surfaceOpener,
    rowsAfterLastShown: (lastShown) => cardPlace.cardStands && windowedMessages.findIndex(({ id }) => id === cardRowId) > windowedMessages.indexOf(lastShown),
  });
  const { turnBusy, lastShownRow } = turnLine;

  const trailing = useTrailingRows(messages, !bot.busy);
  const folded = useFoldedNotices(messages, trailing, turnBusy);
  const rescuing = useRescueGrace(Boolean(bot.busy), mayTakeOver(bot, state.instances), `${botId}:${threadId}`);
  const failed = Boolean(trailing?.failures.length);
  const limitAlreadySaid = lastShownRow !== undefined && codexUsageLimitReached(`${lastShownRow.text ?? ""} ${lastShownRow.tool?.name ?? ""}`);
  const browserPart = browserPartFor(state.browserPart, botId);
  const isEmpty = (windowedMessages.length === 0 || (latestVisibleIndex === -1 && hiddenCount === 0 && !hasMore)) && !bot.busy && !loading && !turnLine.greetingWritten;

  const link = profile.tasks?.find((candidate) => candidate.threadId === threadId)?.link;
  const threadLink = useMemo(() => canWrite
    ? { link, assign: (next: string | null) => dispatch({ type: "updateTask", botId, threadId, patch: { link: next } }) }
    : null, [canWrite, link, botId, threadId, dispatch]);

  return (
    <ThreadLinkMenu thread={threadLink}>
      <OpenBotContext value={bot}>
        <ChatLanguageContext value={rows.locale}>
          <PictureMarking bot={bot} canWrite={canWrite && !bot.awaitingThreadSnapshot}>
            <main ref={root} className="relative flex h-full min-w-0 flex-1 flex-col bg-app">
              <GlassScrollFrame className="flex-1 [--glass-tint:var(--color-app)]">
                <ChatHead
                  bot={bot}
                  pinned={messages.find((message) => message.id === bot.pinnedMessageId)}
                  bubbleStyle={bubbleStyle}
                  besideTheChat={besideTheChat}
                  onCloseFind={findOpen ? closeFind : undefined}
                />
                <ChatTranscript label={t("chat.conversationWith", { name: bot.name })} loading={loading} dockPad={dock.pad} hasStatusSlot={turnLine.hasSlot}
                  scrollRef={scrollRef} clipRef={view.clipRef} transcriptRef={view.transcriptRef} scrollHandlers={view.scrollHandlers}>
                  <EarlierRows loading={olderPending} sentinel={hiddenCount > 0 || hasMore ? view.topSentinelRef : undefined} />
                  {isEmpty && <EmptyChat bot={bot} />}
                  <ComputerCardContext value={work}><ChatRowsContext value={rows}><LiveToolsContext value={liveTools}><AboveScreenContext value={rowsAboveScreen}><ChatBusy busy={busy}><FoldedNoticesContext value={folded}><ConversationImageViewer conversation={transcriptKey} messages={messages} transcript={scrollRef}>
                    <MessagesList
                      messages={painted}
                      transcript={messages}
                      lookups={lookups}
                      place={effectivePlace(task)}
                      pinnedMessageId={bot.pinnedMessageId}
                      today={localDay(Date.now())}
                      editingId={editingId}
                      lastBotTextId={messages.findLast((message) => message.role === "bot" && message.kind === "text")?.id}
                      canRetryLast={!bot.busy && canAskAgain}
                      unreadDividerId={unread.messageId}
                      unreadDividerFading={unread.fading}
                      onRegenerate={askAgain}
                      {...cardPlace}
                      workingLineAnchorId={turnLine.anchorId}
                    />
                  </ConversationImageViewer></FoldedNoticesContext></ChatBusy></AboveScreenContext></LiveToolsContext></ChatRowsContext></ComputerCardContext>
                  <LaterRows count={laterCount} onShow={view.showLater} />
                  {browserPart && <div className="flex justify-start"><BrowserPartLine part={browserPart} /></div>}
                  <FailedReply key={transcriptKey} rows={rescuing ? null : trailing} botId={botId} threadId={threadId} onRetry={canAskAgain ? askAgain : undefined} routine={routine} />
                  <TurnStatus {...turnLine} />
                  <PillClearance key={`pill:${transcriptKey}`} shown={Boolean(work)} />
                </ChatTranscript>
                <TranscriptAnnouncer threadKey={transcriptKey} messages={messages} busy={Boolean(bot.busy)} botName={bot.name} />
                <ChatDock dockRef={dockRef} bot={bot} profile={profile} subagent={subagent} canWrite={canWrite} besideTheChat={besideTheChat} reply={reply} onEditLast={editableId ? editLast : undefined}>
                  <PillsAboveComposer threadId={threadId} work={work} workRowId={cardRowId} atLatest={following} onJump={jumpToLatest} />
                  <ComposerNotices botId={botId} threadId={threadId} isBeside={besideTheChat} engine={answeringModel(profile, threadId, bot.modelSelection).instanceId}
                    showsUsage={canWrite && !rescuing && !failed && !limitAlreadySaid} showsSignIn={canWrite && !failed && !trailing?.notices.length} />
                  {!besideTheChat && !phoneApp() && <CallOnMessageBox bot={bot} bubbleStyle={bubbleStyle} messages={messages} />}
                </ChatDock>
              </GlassScrollFrame>
            </main>
          </PictureMarking>
        </ChatLanguageContext>
      </OpenBotContext>
    </ThreadLinkMenu>
  );
}
