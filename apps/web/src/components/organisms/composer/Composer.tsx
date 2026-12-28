import { memo, useId, useMemo, useRef, useState } from "react";
import { ELEVATED_FLOAT } from "@/components/atoms/elevated";
import { IconButton } from "@/components/atoms/IconButton";
import { useRedrawInANewLanguage } from "@/components/organisms/chat/chat-language";
import { ComposerReplyStrip, ComposerSelectionQuote } from "@/components/organisms/chat/ReplyQuote";
import { SelectionAskPill } from "@/components/organisms/chat/SelectionAskPill";
import { StartedWorkCard, useStartedWorkJoined } from "@/components/organisms/chat/StartedWork";
import { ApprovalDock, useShownApproval } from "@/components/organisms/message-cards/ApprovalPager";
import { approvalsByPlace } from "@/components/organisms/message-cards/PendingApproval";
import { SetupRequestChip, setupRequestPlaceholder } from "@/components/organisms/message-cards/SetupOffer";
import { PointedChips } from "@/components/organisms/mini-apps/PointedChips";
import { X } from "@/icons";
import { botButtonStyle } from "@/lib/bot-button";
import { useOnCall } from "@/lib/call";
import { cn } from "@/lib/cn";
import { pasteAttachment } from "@/lib/composer-attachments";
import { goalTextFromComposer } from "@/lib/composer-commands";
import { useComposerFieldHeight } from "@/lib/composer-dock";
import { useOfferedComposerFiles } from "@/lib/composer-offers";
import { withoutKey } from "@/lib/composer-secret";
import { useDictationKeys } from "@/lib/dictation/use-dictation-keys";
import { forgetFailedComposerSend, markDraftEdited, onDraftText, useComposerChannelMode, useDraftAttachmentPending, useDraftAttachments, useDraftPart, useFailedComposerSends } from "@/lib/drafts";
import { useFollowUpDefault } from "@/lib/follow-up";
import { t } from "@/lib/i18n";
import { setSelectionQuote, useSelectionQuote } from "@/lib/selection-quote";
import { useSendKey } from "@/lib/send-key";
import { phoneApp } from "@/lib/store-app";
import { openCompactableChat } from "@/lib/thread-compaction";
import { usePhoneLayout } from "@/lib/use-media-query";
import { currentTaskBot, useStore, visibleMessages, type Bot, type Message } from "@/state/store";
import "@/styles/composer.css";
import { sentFollowUp } from "../../../../../../packages/shared/follow-up";
import { BoxTroubleLine } from "./BoxTroubleLine";
import { CommandList } from "./CommandList";
import { ComposerActions } from "./ComposerActions";
import { ComposerAttachmentStrip } from "./ComposerAttachments";
import { ComposerFailedSends, ComposerMarksNotSent } from "./ComposerFailedSends";
import { ComposerField } from "./ComposerField";
import { AttachNoticeCard, PickProblemCard, useComposerFilePickers } from "./ComposerFilePickers";
import { KeyGateWarning } from "./ComposerKeyWarning";
import { ComposerPlusMenu, GoalChip } from "./ComposerPlusMenu";
import { QueuedComposerMessages } from "./ComposerQueuedMessages";
import { ComposerResendNotice } from "./ComposerResendNotice";
import { ComposerResizeEdge } from "./ComposerResizeEdge";
import { composerPlaceholder, pendingQuestion, SIMPLE_COMPOSER } from "./composer-simple";
import { useHintFits, usePillHeight, useSlideOnChange, useStackedField } from "./composer-wrap";
import { FileDropZone } from "./FileDropZone";
import { MentionList } from "./MentionList";
import { NotesWaitingLine } from "./NotesWaiting";
import { offeredCommands } from "./offered-commands";
import type { SuggestionKeys } from "./SuggestionList";
import { useBoxDictation } from "./use-box-dictation";
import { useComposerField, wordsOf } from "./use-composer-field";
import { useComposerFiles } from "./use-composer-files";
import { useComposerPaste } from "./use-composer-paste";
import { useComposerSend } from "./use-composer-send";
import { useKeyGate } from "./use-key-gate";
import { useQueuedMessages } from "./use-queued-messages";
import { useSendHold } from "./use-send-hold";
import { useTypedYes } from "./use-typed-yes";

export const Composer = memo(function Composer({ bot: profile, onEditLast, replyTo = null, onClearReply, onConsumeReply, onRestoreReply, invitation }: {
  bot?: Bot;
  onEditLast?: () => void;
  replyTo?: Message | null;
  onClearReply?: () => void;
  onConsumeReply?: () => void;
  onRestoreReply?: (message: Message, threadId: string) => void;
  invitation?: string;
}) {
  useRedrawInANewLanguage();
  const { state, dispatch } = useStore();
  const bot = profile && currentTaskBot(profile);
  const threadId = bot?.threadId ?? "", draftId = `bot:${bot?.id ?? ""}:${threadId}`;
  const isLocked = Boolean(bot?.awaitingThreadSnapshot), busy = Boolean(bot?.busy);
  const isPhoneLayout = usePhoneLayout(), isPhoneApp = phoneApp();
  const ownSendKey = useSendKey(), sendKey = isPhoneApp ? "mod-enter" : ownSendKey;
  const [attachments, setAttachments] = useDraftAttachments(draftId, bot && `bot:${bot.id}`);
  const [mode, setMode] = useComposerChannelMode(draftId);
  const quote = useSelectionQuote(draftId), failedSends = useFailedComposerSends(draftId);
  const field = useComposerField({ draftId, replyToId: replyTo?.id ?? null });
  const isTypedGoal = useDraftPart(draftId, (text) => goalTextFromComposer(text) !== null);

  const takesImages = Boolean(bot && state.instances.find((one) => one.instanceId === bot.modelSelection.instanceId)?.capabilities?.images);
  const files = useComposerFiles({ field, threadId: bot?.threadId, botId: bot?.id, setAttachments, takesImages });
  const pickers = useComposerFilePickers((picked) => void files.pick(picked));
  useOfferedComposerFiles(draftId, (offered) => void files.pick(offered));
  const paste = useComposerPaste({ field, files, threadId, botId: bot?.id, takesImages });
  const isAttaching = useDraftAttachmentPending(draftId);
  const waitsForUpload = isAttaching || attachments.some((one) => one.kind !== "paste" && one.uploading);

  const asks = approvalsByPlace(bot ? visibleMessages(bot) : []), approval = useShownApproval(asks.docked, threadId, bot?.id);
  const typedYes = useTypedYes({ pending: approval.shown ?? asks.inChat, threadId, botId: bot?.id, draftId });
  const keyGate = useKeyGate({
    words: { read: () => `${threadId}\n${wordsOf(field.read())}`, whole: field.read, subscribe: (listener) => onDraftText(draftId, listener) }, messages: bot?.messages, botName: bot?.name ?? "", bots: bot ? [bot.id] : [],
    removeFromDraft: (key) => { const rest = withoutKey(field.read(), key); field.write(rest); field.caret.move(rest.length); },
    replaceInDraft: (key, name) => {
      field.write(field.read().replace(key, name));
      files.edit((all) => all.map((one) => one.kind === "paste" && one.text.includes(key) ? { ...pasteAttachment(one.text.replace(key, name)), id: one.id } : one));
    },
    landPaste: paste.land,
    focus: field.focus,
  });

  const onCall = useOnCall();
  const take = useBoxDictation({ field, onCall: onCall !== null });
  const { sendHeld, holdSend } = useSendHold(busy, isPhoneLayout, `${threadId}|${bot?.id}`);
  const contextOf = openCompactableChat(bot);
  const preferred = useFollowUpDefault();
  const followUp = (alternate: boolean) => sentFollowUp({ running: busy, alternate, preferred }) ?? undefined;
  const { send, retryFailed, editFailed } = useComposerSend({
    bot, threadId, field, files, attachments, setAttachments, mode, setMode, replyTo, quote, takesImages, take,
    compactable: Boolean(contextOf), refuses: isLocked || waitsForUpload, sentAsYes: typedYes.allows, holdsForVault: keyGate.holds, holdUntilTurn: holdSend, usualFollowUp: followUp(false),
    onConsumeReply, onRestoreReply,
  });
  const sendTyped = (alternate: boolean) => send(followUp(alternate));

  const shellRef = useRef<HTMLDivElement>(null), contentRef = useRef<HTMLDivElement>(null);
  useDictationKeys(!isLocked, shellRef, { takeRunning: take.running, sendKey, toggle: take.toggle, finish: take.finish, cancel: take.cancel, send: () => sendTyped(false) });
  const draggedHeight = useComposerFieldHeight(), height = isPhoneLayout ? null : draggedHeight;
  const { stacked: wraps, measure: measureWrap } = useStackedField(field.inputRef, !isPhoneLayout || isPhoneApp, draftId, !isPhoneLayout);
  const isOwnRow = wraps || (!isPhoneLayout && (attachments.length > 0 || height !== null));
  const isTall = !isPhoneLayout && (isOwnRow || Boolean(replyTo) || Boolean(quote));
  const composing = useRef(false), [resizing, setResizing] = useState(false), [draggedOver, setDraggedOver] = useState(false);
  const { height: pillHeight, measure: measurePill } = usePillHeight(shellRef, contentRef, !isPhoneLayout, isTall, resizing, composing);
  useSlideOnChange(() => field.inputRef.current?.parentElement, isOwnRow, !isPhoneLayout);
  const joinsPanelAbove = useStartedWorkJoined(threadId);

  const commandKeys = useRef<SuggestionKeys>(null), mentionKeys = useRef<SuggestionKeys>(null);
  const builtIn = offeredCommands(state, bot, Boolean(contextOf));
  const keyHintId = useId(), hintsKeys = busy && !isPhoneLayout && !isPhoneApp && !isLocked && !take.running;
  const queued = useQueuedMessages({ bot, threadId, field, locked: isLocked, blocking: Boolean(approval.shown) });
  const stopTurn = () => { if (bot) dispatch({ type: "interrupt", botId: bot.id, threadId }); };
  const quoteWords = (next: string | null) => { markDraftEdited(draftId); setSelectionQuote(draftId, next); };
  const color = bot?.color ?? "green", ownButton = useMemo(() => botButtonStyle(color), [color]);

  const hint = (shortHint: boolean) => composerPlaceholder({
    approval: Boolean(approval.shown ?? asks.inChat), attaching: isAttaching, attached: attachments.length > 0, listening: take.hearing, transcribing: take.phase === "finishing",
    replying: Boolean(replyTo), busy, goal: mode === "goal", botName: bot?.name ?? "", invitation, setupHint: setupRequestPlaceholder(bot, threadId), question: pendingQuestion(bot?.messages), shortHint,
  });
  const longHintFits = useHintFits(field.inputRef, hint(false));

  return (
    <div className={cn("pointer-events-none relative px-5", isPhoneLayout ? "pb-3" : "pb-4")}>
      {pickers.problem && <PickProblemCard pickers={pickers} />}
      {files.notice && <AttachNoticeCard notice={files.notice} onDismiss={() => files.setNotice(null)} onPick={pickers.files} />}
      {bot && contextOf && !isLocked && <ComposerResendNotice botId={bot.id} task={contextOf} busy={busy} draftId={draftId} />}
      <div className="group/dock pointer-events-auto relative w-full">
        <KeyGateWarning gate={keyGate} onSend={send} />
        <ComposerFailedSends sends={failedSends} onRetry={retryFailed} onEdit={editFailed} onDismiss={(failed) => forgetFailedComposerSend(draftId, failed.id)} />
        <ComposerMarksNotSent draftId={draftId} />
        <CommandList keys={commandKeys} field={field} bot={bot} threadId={threadId} builtIn={builtIn} onPicked={() => setMode("chat")} />
        <MentionList keys={mentionKeys} field={field} bot={bot} threadId={threadId} />
        {approval.shown && <ApprovalDock approval={approval} threadId={threadId} bot={bot} onCancelTurn={stopTurn} />}
        <PointedChips threadId={threadId} />
        {bot && <SetupRequestChip bot={bot} threadId={threadId} />}
        <FileDropZone onFiles={(dropped) => void files.bringIn(dropped)} onDraggingChange={setDraggedOver} />
        <NotesWaitingLine botId={bot?.id} />
        {take.problem && <BoxTroubleLine problem={take.problem} onLeave={take.dismissProblem} onRetry={isPhoneApp ? take.toggle : undefined} onThisDevice={take.startOnThisDevice} />}
        <QueuedComposerMessages {...queued} />
        <StartedWorkCard threadId={threadId} botId={bot?.id} joined={!isPhoneLayout} />
        <div className="relative">
          <div aria-hidden data-composer-backdrop className={cn("pointer-events-none absolute -left-5 -right-5 top-0 bg-app", isPhoneLayout ? "-bottom-3" : "-bottom-4")} />
          <div ref={shellRef} data-tour="composer" data-multiline={isTall ? "" : undefined} data-drag-over={!isPhoneLayout && draggedOver ? "" : undefined} style={pillHeight === undefined ? undefined : { height: pillHeight }}
            className={cn("@container/composer relative z-[1]", isPhoneLayout ? "flex items-end gap-2" : cn(SIMPLE_COMPOSER, isTall ? "rounded-card" : "rounded-tile", joinsPanelAbove && "rounded-t-none"))}>
            {!isPhoneLayout && !isLocked && <ComposerResizeEdge shellRef={shellRef} inputRef={field.inputRef} onResizing={setResizing} />}
            <div ref={contentRef} className={isPhoneLayout ? cn("flex min-h-[48px] min-w-0 flex-1 flex-col justify-center rounded-open-card p-2", ELEVATED_FLOAT) : "flex shrink-0 flex-col"}>
              {replyTo && <ComposerReplyStrip message={replyTo} fallbackName={bot?.name} onClear={onClearReply} />}
              {quote && <ComposerSelectionQuote quote={quote} onClear={() => { quoteWords(null); field.refocusIfFree(); }} />}
              <SelectionAskPill enabled={!isPhoneLayout && !isLocked} onAsk={(selected) => {
                if (!shellRef.current?.getClientRects().length) return;
                quoteWords(selected);
                field.focusEnd();
              }} />
              <ComposerAttachmentStrip items={attachments} onRemove={files.remove} onRetry={files.retry} onDisplayInChatBox={files.typeOut} onNotice={files.setNotice} flash={files.flash} />
              <div data-composer-row style={ownButton} className={cn("flex items-end", isPhoneLayout ? "gap-1" : "gap-2", isOwnRow && "flex-wrap gap-y-2")}>
                {pickers.inputs}
                {!isLocked && (isPhoneLayout
                  ? isPhoneApp && take.hearing
                    ? <IconButton data-dictation-cancel="" onClick={take.cancel} label={t("composer.dictation.discard")}><X size={22} /></IconButton>
                    : <ComposerPlusMenu onAttach={pickers.files} attachChoices={pickers.choices} circle />
                  : (
                    <div className="flex shrink-0 items-center gap-1">
                      <ComposerPlusMenu onAttach={pickers.files} attachChoices={pickers.choices} onPoint={bot && !bot.sidebarHidden && window.takoDesktop?.point ? () => void window.takoDesktop?.point?.start(bot.id) : undefined} />
                      {mode === "goal" && !isTypedGoal && <GoalChip onTurnOff={() => { markDraftEdited(draftId); setMode("chat"); }} />}
                    </div>
                  ))}
                <ComposerField field={field} bot={bot} builtIn={builtIn} lists={[commandKeys, mentionKeys]} take={take} sendKey={sendKey}
                  isPhoneLayout={isPhoneLayout} isOwnRow={isOwnRow} isLocked={isLocked} hasRing={Boolean(contextOf) && !isLocked} height={height}
                  hint={hint(isPhoneApp || !longHintFits)} label={invitation ?? t("composer.placeholder.bot", { name: bot?.name ?? "" })} keyHintId={hintsKeys ? keyHintId : undefined}
                  attachments={attachments} isReplying={Boolean(replyTo)} onTyped={typedYes.noteInput} composing={composing} onLaidOut={() => { measureWrap(); measurePill(); }} onPaste={(event) => paste.onPaste(event, keyGate.holdsPaste)}
                  onSend={sendTyped} onRemoveAttachment={files.remove} onClearReply={onClearReply} onEditLast={onEditLast} />
                <ComposerActions bot={bot} draftId={draftId} contextOf={isLocked ? undefined : contextOf} take={take} sendKey={sendKey}
                  isPhoneLayout={isPhoneLayout} isOwnRow={isOwnRow} isLocked={isLocked} hasAttachments={attachments.length > 0} isHeld={Boolean(sendHeld)} waitsForUpload={waitsForUpload}
                  steers={followUp(false) === "steer"} keyHintId={hintsKeys ? keyHintId : undefined} onSend={sendTyped} onStop={stopTurn} />
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
});
