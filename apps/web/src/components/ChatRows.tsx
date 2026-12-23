import { createContext, memo, use, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type Dispatch } from "react";
import { phoneApp } from "@/lib/store-app";
import { RefreshCw, Webhook } from "../icons";
import { ChatBusyContext, MESSAGE_ROW, MessageActions, messageActionClass, ReplyAction } from "@/components/MessageActions";
import { ReactAction, ReactionChips } from "@/components/Reactions";
import { copyItem, useAskedTruncate, useBotMessageMenu, userMessageMenu } from "@/components/message-menu";
import { useSpeech } from "@/lib/tts/useSpeech";
import { useDesktopCapabilities } from "@/components/DesktopCapabilities";
import { api, useStore, formatTime, type Action, type Bot, type ConfigStatus, type InstanceInfo, type Message, type AppState } from "@/state/store";
import { EngineSetupCard } from "@/components/lazy-screens";
import { CHATGPT_USAGE_URL, ManageUsageLink } from "./ChatGptPlanStatus";
import { CODEX_USAGE_URL, codexUsageLimitReached } from "../../../../packages/shared/codex-usage-limit";
import { ClaudeUpdatePrompt } from "./ClaudeUpdatePrompt";
import { MacCuaRecoveryActions } from "./MacCuaRecoveryActions";
import { macCuaPermissionMessage, missingMacCuaPermissions } from "@/lib/mac-cua-permissions";
import { claudeUpdateTarget, failedTurnCause, signedOutEngine } from "@/lib/failed-turn";
import { blockerDetail, failedReplyDetail, failedReplyKind, ownKeyCommand } from "@/lib/failed-reply";
import { resetTime } from "@/lib/limit-resets";
import { openBotSettings } from "./bot-panel/panel-link";
import { providerName } from "@/lib/simple-model-menu";
import { openPlaceAction, placeRowViewFor, usePlaceSeat, useWorksOnInline } from "@/lib/place-view";
import type { PlaceRow } from "../../../../packages/shared/place-view";
import { botTextForDisplay, isPureLeakedBotText } from "../../../../packages/shared/system-message-guard.ts";
import { ConversationalReply, QuickModelNote, useReplySegments } from "./ConversationalReply";
import { isProviderSafetyBlock, PROVIDER_SAFETY_GUIDANCE, PROVIDER_SAFETY_HELP_URL } from "../../../../packages/shared/provider-safety";
import { isCancelledTranscriptRow, PERSON_STOPPED_TURN_NAME } from "../../../../packages/shared/client-cancel";
import { isThisComputerNotGranted, isThisComputerNotReady } from "../../../../packages/shared/your-computer";
import { BotAvatar } from "./Avatar";
import { normalizeState } from "@/lib/mascot";
import { peerLine, peerRequest, threadMail, type PeerLine } from "@/lib/peer-message";
import { OWN_ENTRANCE } from "@/hooks/use-arrival-flow";
import { usePrefersReducedMotion } from "@/components/mascot-clock";
import { dropSendLaunch, enterFromComposer, growFromMascot, hasSendLaunch } from "./bubble-entrance";
import { routineStartName } from "./RoutineStartLine";
import { isSettledRow } from "@/lib/stop-turn";
import { ChatMarkdown } from "./ChatMarkdown";
import { LiveToolsContext } from "@/hooks/use-live-tool-ids";
import { VoiceNoteBubble, type VoiceNoteAttachment } from "./VoiceNoteBubble";
import type { MentionPeer } from "@/lib/mentions";
import { asksPerson, OffWhileOffline } from "./OfflineDevice"; import { useOtherDevice } from "@/lib/other-device";
import { grokAccentText, userBubbleStyle } from "@/lib/user-bubble-tone";
import { ToolActivity } from "./ToolActivity";
import { DataResultChip } from "./DataResultChip"; import { DocumentCard } from "./documents/DocumentCard";
import { withRefPeers } from "@/lib/mention-picks";
import { ThreadRefText } from "./ThreadRefs";
import { optionsCardRow, settledCardGoes } from "./OptionsCardRow";
import { MessageBoundary } from "./MessageBoundary";
import { RichMessageRow, UserLineNote, richRowKind } from "./RichMessageRow"; import { SetupOffer } from "./SetupOffer";
import { FoldedNoticesContext } from "./FailedReplyCard";
import { CARD_ACTION, ChatErrorCard } from "./ChatErrorBanner";
import { isAutoSummaryRow } from "@/lib/auto-summary";
import { useLimitResetContinue } from "./EngineUsage";
import { QuotedText, ReplyQuote } from "./ReplyQuote"; import { useQuotedMessage } from "@/lib/quoted-messages";
import { ConnectorCard } from "./ConnectorCard";
import { SecretRequestCard } from "./SecretRequestCard";
import { SignInRequestCard } from "./SignInRequestCard";
import { RoutineRunRow } from "./RoutineRunCard"; import { InboxAnswers, InboxCaption, RelayLabel } from "./InboxLine"; import { InboxCardSlot } from "./inbox/InboxCard";
import { CallRecordRow } from "./CallRecordRow";
import { AttachmentGallery, collectMessageFiles, replyAttachmentGroup, splitMessageAttachments } from "./AttachmentGallery";
import { ScreenFrame } from "./ScreenFrame";
import { noteMediaSizes } from "@/lib/image-cache";
import { SpeakButton } from "./SpeakButton";
import { toolPlace, type EffectivePlace } from "@/lib/place";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { groupTranscript, isStatusActivity, statusActivity } from "@/lib/activity-runs";
import { ActivityRun } from "./ActivityRun";
import { AdvancedTurn } from "./advanced/AdvancedTurn"; import { turnExtras } from "@/lib/advanced-turns"; import { ReplyDetails } from "./advanced/ReplyDetails";
import { BubbleEditor } from "./BubbleEditor";
import { ReplyBlocks } from "./ReplyBlocks";
import { webhookMessageView } from "@/lib/webhook-message";
import { splitTranscriptAttachments } from "@/lib/composer-attachments";
import { NewMessagesDivider } from "./NewMessagesDivider";
import { EventRow, LINE_ACTION } from "./EventRow";
import { eventOf, linesInARow, type EventLine } from "@/lib/event-of";
import { taskTitles } from "@/lib/task-titles";
import { ConnectAiDialog } from "./onboarding/ConnectAi";
import { unreadMessageIds } from "@/lib/unread-divider";
import { type TranscriptLookups } from "@/lib/transcript-derivations"; import { DaySeparator } from "./DaySeparator";
import { withoutCitationMarkers } from "@/lib/citations";
import { splitReplyBlocks } from "@/lib/formatted-reply";
import { otherSpeaker } from "@/lib/own-profile";
import { SettledChangeEvent, showsSettledChange } from "./ApprovalCard";
import { emojiOnly, EMOJI_ONLY_TEXT, joinedCorners, needsStamp, quietRow, simpleRowLayout, SIMPLE_BOT_BUBBLE, SIMPLE_BUBBLE_MAX, SIMPLE_BUBBLE_TEXT, SIMPLE_STACKED, SIMPLE_USER_BUBBLE, type BubbleJoin } from "./chat-bubble";

const USER_COLLAPSE_CHARS = 600;
const USER_COLLAPSE_LINES = 8;

export interface ChatRows {
  botId: string; threadId: string; botName: string; botColor: Bot["color"]; voiceId?: string;
  tts: ConfigStatus["tts"]; localVoice: boolean;
  hasMore: boolean; bots: readonly Bot[];
  mentionPeers: readonly MentionPeer[]; mentionPerson: { profileName?: string };
  viewerPersonKey?: string | null;
  focus: AppState["focusMessage"];
  showToolCalls: boolean;
  locale: string;
  bubbleStyle?: ReturnType<typeof userBubbleStyle>;
  dispatch: Dispatch<Action>;
  conversational: boolean; simple?: boolean; canReact: boolean;
  openedAt: number;
  cancelTool?: (itemId: string) => void;
  shows: ChatShows;
}

export type ChatShows = { trace: boolean; model: boolean; usage: boolean; timing: boolean; modelLabel: (id: string) => string };

export const ChatRowsContext = createContext<ChatRows | null>(null);

function useChatRows(): ChatRows {
  const rows = useContext(ChatRowsContext);
  if (!rows) throw new Error("a chat row outside ChatView");
  return rows;
}

export function ErrorRow({
  message,
  headline: plainHeadline,
  onRetry,
  action,
  setupInstance,
  claudeUpdateInstance,
  classifiedFailure,
}: {
  message: string;
  headline?: string;
  classifiedFailure?: { tone?: "info"; errorRef?: string };
  onRetry?: () => void;
  action?: { label: string; onClick: () => void } | null;
  setupInstance?: InstanceInfo;
  claudeUpdateInstance?: InstanceInfo;
}) {
  const { capabilities, ready } = useDesktopCapabilities();
  const failedPermissions = missingMacCuaPermissions(message);
  const currentPermissions = missingMacCuaPermissions(capabilities.localComputer.message);
  const macCuaReason = ready && capabilities.host.platform === "darwin" &&
    capabilities.localComputer.available === false && capabilities.localComputer.reasonCode !== "remote-server" &&
    isThisComputerNotReady(message) &&
    failedPermissions.length > 0 && failedPermissions.join(",") === currentPermissions.join(",")
    ? macCuaPermissionMessage(currentPermissions, capabilities.localComputer.message)
    : null;
  const notGranted = isThisComputerNotGranted(message);
  const headline = macCuaReason ?? (notGranted ? t(capabilities.host.platform === "darwin" ? "chat.error.cantUseThisMac" : "chat.error.cantUseThisComputer") : null) ?? plainHeadline ?? message;
  const pageIsOnAnotherServer = notGranted && ready && capabilities.localComputer.available;
  const details = pageIsOnAnotherServer ? t("chat.error.notTheAppsServer") : message;
  const usageUrl = action ? null : message.includes("subscription_sharing_usage_limit_exceeded") ? CHATGPT_USAGE_URL : codexUsageLimitReached(message) ? CODEX_USAGE_URL : null;
  const setup = setupInstance && !(setupInstance.snapshot.state === "available" && setupInstance.snapshot.authenticated !== false);
  const safety = !usageUrl && !claudeUpdateInstance && isProviderSafetyBlock(message);
  const button = usageUrl ? (
    <ManageUsageLink href={usageUrl} className="ui-button ui-button-pill border-transparent bg-ink text-app hover:brightness-110" />
  ) : claudeUpdateInstance || safety || setup ? null : action !== undefined ? (
    action && <button type="button" onClick={action.onClick} className={CARD_ACTION}>{action.label}</button>
  ) : onRetry ? (
    <button type="button" onClick={onRetry} className={CARD_ACTION}><RefreshCw size={14} aria-hidden="true" /> {t("chat.retry")}</button>
  ) : null;
  return (
    <div className="flex justify-start">
      <ChatErrorCard
        className="w-fit max-w-[min(var(--chat-bubble-max),var(--chat-bubble-pct))]"
        tone={classifiedFailure?.tone}
        icon={classifiedFailure?.tone === "info" ? "gauge" : undefined}
        title={headline}
        details={!classifiedFailure && headline !== message ? details : null}
        actions={button}
      >
        {classifiedFailure?.errorRef && <span data-error-ref="" title={t("failedReply.refTitle")} className="block text-[12px] text-ink-tertiary tabular-nums">{t("failedReply.ref", { ref: classifiedFailure.errorRef })}</span>}
        {macCuaReason && <MacCuaRecoveryActions reason={message} />}
        {!usageUrl && claudeUpdateInstance ? (
          <ClaudeUpdatePrompt instance={claudeUpdateInstance} onRetry={onRetry} />
        ) : safety ? (
          <p className="mt-1 text-ink-secondary">
            {PROVIDER_SAFETY_GUIDANCE}{" "}
            <a href={PROVIDER_SAFETY_HELP_URL} target="_blank" rel="noreferrer" className="underline">{t("chat.error.providerSafetyLink")}</a>
          </p>
        ) : !usageUrl && setup ? (
          <EngineSetupCard instance={setupInstance} className="mt-2 text-ink-secondary" />
        ) : null}
      </ChatErrorCard>
    </div>
  );
}

function PlaceFailedRow({ place, botId, threadId, onRetry }: {
  place: PlaceRow;
  botId: string;
  threadId?: string;
  onRetry?: () => void;
}) {
  const { state, dispatch } = useStore();
  const { capabilities } = useDesktopCapabilities();
  const seat = usePlaceSeat(capabilities.host.platform);
  const bot = state.bots.find((candidate) => candidate.id === botId);
  const view = placeRowViewFor(place, seat, useWorksOnInline(bot?.computer));
  const id = view.action?.id;
  const onClick = !id ? undefined
    : id === "try-again" ? onRetry
    : () => { openPlaceAction(id, { botId, threadId }, dispatch); };
  const label = id === "open-computer-panel" ? t("chat.error.openScreen") : view.action?.label;
  return <ErrorRow message={view.line} action={label && onClick ? { label, onClick } : null} />;
}

export function FailedTurnRow({ tool, engine, onRetry, botId, threadId }: {
  tool: NonNullable<Message["tool"]>;
  engine: InstanceInfo | undefined;
  onRetry?: () => void;
  botId?: string;
  threadId?: string;
}) {
  const resume = useLimitResetContinue(botId, threadId, tool.limitResetsAt);
  const { dispatch } = useStore();
  if (tool.place && botId) return <PlaceFailedRow place={tool.place} botId={botId} threadId={threadId} onRetry={onRetry} />;
  const cause = failedTurnCause(tool.name) ?? tool.name;
  if (tool.partial) return null;
  const kind = failedReplyKind(tool, engine, true);
  const signedOut = kind === "signed_out" ? signedOutEngine(tool, engine) : undefined;
  const fix = kind === "key_rejected" ? { label: t("failedReply.updateKey"), onClick: () => dispatch({ type: "toggleAppSettings", open: true, section: "connections" }) }
    : kind === "folder_gone" && botId ? { label: t("botPanel.page.folder"), onClick: () => openBotSettings(dispatch, "access", { botId, page: "folder" }) }
    : undefined;
  const limited = kind === "usage_limit";
  const ai = engine ? providerName(engine) : t("failedReply.limitHold.anAi");
  const headline = signedOut ? t("chat.error.signedOut", { name: signedOut.displayName })
    : limited ? (tool.limitResetsAt ? t("failedReply.limitHit", { ai, time: resetTime(tool.limitResetsAt) }) : t("failedReply.limitHitUnknown", { ai }))
    : tool.blocker ? blockerDetail(tool.blocker)
    : failedReplyDetail(kind, engine?.displayName ?? t("failedReply.yourAi"), false, ownKeyCommand(engine));
  return (
    <ErrorRow
      message={cause}
      headline={headline}
      classifiedFailure={{ ...(limited ? { tone: "info" as const } : {}), ...(tool.errorRef && !limited ? { errorRef: tool.errorRef } : {}) }}
      onRetry={onRetry}
      action={fix ?? resume}
      setupInstance={tool.setup && !fix ? engine : undefined}
      claudeUpdateInstance={tool.claudeUpdate ? claudeUpdateTarget(engine) : undefined}
    />
  );
}


const Bubble = memo(function Bubble({
  message,
  emerging = false,
  eagerAttachments = false,
  joinAbove = false,
  joinBelow = false,
  editing,
  pinned,
  versions,
  onStartEdit,
  onCancelEdit,
  onSubmitEdit,
  onRegenerate,
  replyTarget: loadedReplyTarget,
  onReply,
  underItsLine = false,
}: {
  message: Message;
  underItsLine?: boolean;
  emerging?: boolean;
  eagerAttachments?: boolean;
  joinAbove?: boolean;
  joinBelow?: boolean;
  editing: boolean;
  pinned: boolean;
  versions?: readonly Message[];
  onStartEdit: (messageId: string) => void;
  onCancelEdit: () => void;
  onSubmitEdit: (messageId: string, text: string) => void;
  onRegenerate?: () => void;
  replyTarget?: Message;
  onReply: (message: Message) => void;
}) {
  const { botId, threadId, botName, voiceId, tts, localVoice, bots, mentionPeers, mentionPerson, focus, dispatch, bubbleStyle, conversational, canReact, openedAt, viewerPersonKey } = useChatRows(), busy = onRegenerate || versions ? use(ChatBusyContext) : false;
  const remoteClient = window.duskDesktop?.remoteClient?.active === true, offline = useOtherDevice()?.offline, replyTarget = useQuotedMessage(threadId, message.replyToId, loadedReplyTarget);
  const peer = peerLine(message) ?? peerRequest(message, botId);
  const user = message.role === "user" && !peer;
  const speaker = user ? otherSpeaker(message, viewerPersonKey ?? null) : null;
  const ownBubbleStyle = speaker ? undefined : bubbleStyle;
  const [expanded, setExpanded] = useState(false);
  const focusedSearch = focus?.messageId === message.id && Boolean(focus.matchText);
  const speech = useSpeech();
  const speaking = speech.messageId === message.id && speech.status !== "idle";
  const rawText = peer ? peer.body : (message.text ?? "");
  const text = user ? rawText : botTextForDisplay(rawText);
  const truncate = useAskedTruncate(canReact && message.kind === "text" && message.parentId && !message.id.startsWith("optimistic-")
    ? () => dispatch({ type: "truncateFrom", botId, threadId, messageId: message.id }) : undefined);
  const botMenu = useBotMessageMenu({
    text,
    botId,
    messageId: message.id,
    voiceId,
    tts,
    localVoice,
    canSpeak: message.kind === "text" && !peer,
    onRegenerate: !busy && !offline ? onRegenerate : undefined,
    onTruncate: peer ? undefined : truncate,
    pin: remoteClient || offline ? undefined : {
      pinned,
      onToggle: () => dispatch({ type: "updateTask", botId, threadId, patch: { pinnedMessageId: pinned ? "" : message.id } }),
    }, onStopSending: message.automation && !remoteClient && !offline ? () => void api("/api/proactive/stop", { method: "POST", body: JSON.stringify({ threadId, messageId: message.id }) }).catch(() => {}) : undefined,
  });
  noteMediaSizes(message.media);
  const attached = useMemo(() => splitMessageAttachments(message.attachments), [message.attachments]);
  const generatedPaths = attached.images;
  const linkedFiles = useMemo(
    () => user ? [] : [...attached.files, ...collectMessageFiles(text, [...attached.images, ...attached.files.map((file) => file.path)])],
    [user, text, attached],
  );
  const group = useMemo(
    () => !user && text.trim() ? replyAttachmentGroup(text, message.attachments) : null,
    [user, text, message.attachments],
  );
  const voiceNotes = useMemo(
    () => message.attachments?.filter((attachment): attachment is VoiceNoteAttachment => attachment.kind === "audio") ?? [],
    [message.attachments],
  );
  const join: BubbleJoin = { above: joinAbove, below: joinBelow };
  const fresh = !emerging && message.at > openedAt && !isSettledRow(message.id);
  const reply = useReplySegments(conversational && !user && !peer && !replyTarget && message.kind === "text", text);
  const split = reply.segments.length > 1;
  const blocks = useMemo(() => !user && !peer && !split && text ? splitReplyBlocks(text) : null, [user, peer, split, text]);
  const tabled = Boolean(blocks?.some((block) => block.kind === "table"));
  const webhookView = user ? webhookMessageView(text) : null;
  const cited = user && !webhookView ? withoutCitationMarkers(text) : text;
  const attachments = user && !webhookView ? splitTranscriptAttachments(cited) : null;
  const visibleText = webhookView?.task ?? attachments?.display ?? text;
  const hasAttachments = Boolean(cited !== text || (attachments && (attachments.images.length || attachments.files.length)));
  const imagesAbove = attachments && (attachments.images.length > 0 || attachments.files.length > 0) && visibleText.trim() ? attachments : null;
  const attachmentsOnly = !webhookView && !replyTarget && !visibleText.trim() &&
    (user ? hasAttachments : generatedPaths.length + linkedFiles.length > 0);
  const collapsible =
    user && !webhookView && !expanded && (visibleText.length > USER_COLLAPSE_CHARS || visibleText.split("\n").length > USER_COLLAPSE_LINES);
  useEffect(() => {
    if (focusedSearch && collapsible) setExpanded(true);
  }, [focusedSearch, collapsible, focus?.nonce]);
  const reduced = usePrefersReducedMotion();
  const own = useRef<{ bubble: HTMLDivElement | null; entered: boolean }>({ bubble: null, entered: false });
  const [entrance] = useState<"send" | "grow" | null>(() => {
    if (!fresh) return null;
    if (!user) return message.kind === "text" ? "grow" : null;
    const plain = !webhookView && Boolean(visibleText.trim()) && (phoneApp() ? !hasAttachments || Boolean(imagesAbove) : !hasAttachments && !emojiOnly(visibleText));
    return plain && hasSendLaunch(message.sendId) ? "send" : dropSendLaunch(message.sendId);
  });
  useLayoutEffect(() => {
    const parts = own.current;
    if (parts.entered || !entrance || !parts.bubble) return;
    parts.entered = true;
    if (entrance === "grow") growFromMascot(parts.bubble, reduced);
    else enterFromComposer(parts.bubble, message.sendId, reduced);
  }, [entrance, reduced, message.sendId]);

  if (user && editing && !webhookView && !hasAttachments) {
    return (
      <div className="flex w-full justify-end">
        <BubbleEditor initial={text} bubbleStyle={bubbleStyle} onCancel={onCancelEdit} onSubmit={(edited) => onSubmitEdit(message.id, edited)} />
      </div>
    );
  }

  const mediaSplit = Boolean(!user && !split && !tabled && text.trim() && (voiceNotes.length > 0 || generatedPaths.length + linkedFiles.length > 0 || (group && group.images.length + group.files.length > 0)));
  const bigEmoji = !webhookView && !replyTarget && !hasAttachments && !split && !tabled && !mediaSplit && !collapsible && emojiOnly(visibleText);
  const floatReactions = Boolean(message.reactions?.length && !split && !attachmentsOnly && !webhookView);
  const mediaReactions = floatReactions && mediaSplit;
  const reactionsOnBubble = floatReactions && !mediaSplit && !tabled;
  const mediaChips = mediaReactions && <ReactionChips float threadId={threadId} message={message} bots={bots} align="start" canReact={canReact} />;
  const togglePin = () =>
    dispatch({ type: "updateTask", botId, threadId, patch: { pinnedMessageId: pinned ? "" : message.id } });
  const botActions = !user && (
    <MessageActions side="bot" forceOpen={speaking} menu={[...copyItem(text), ...botMenu]}>
      {canReact && !peer && <ReactAction threadId={threadId} message={message} />}
      <ReplyAction onReply={() => onReply(message)} />
      {text && speaking && <SpeakButton text={text} botId={botId} messageId={message.id} voiceId={voiceId} tts={tts} localVoice={localVoice} className={cn(messageActionClass, "text-accent")} />}
    </MessageActions>
  );

  return (
    <div {...{ [MESSAGE_ROW]: "", ...(entrance ? { [OWN_ENTRANCE]: "" } : {}) }} data-sent-at={message.at || undefined} data-arrival={fresh ? (user ? "end" : "start") : undefined} className={cn("group relative flex w-full flex-col", (reactionsOnBubble || (mediaReactions && !group)) && "pt-[26px]", user ? "items-end" : "items-start", join?.above && SIMPLE_STACKED)}>
      {message.relay ? <RelayLabel message={message} /> : peer && !underItsLine && <PeerLabel peer={peer} />}
      {speaker && <div className="mb-0.5 px-1 text-[12px] font-medium text-ink-secondary">{speaker}</div>}
      {imagesAbove && <AttachmentGallery media={message.media} images={imagesAbove.images} files={imagesAbove.files} message={{ threadId, messageId: message.id }} eager={eagerAttachments} align="end" className="mb-1" />}
      <div data-own-row={user ? "" : undefined} className={cn("flex w-full items-center gap-1.5", user ? "justify-end" : "justify-start")}>
        {user && (
          <MessageActions
            side="user"
            menu={[
              ...copyItem(visibleText),
              ...userMessageMenu({
                onEdit: !offline && !speaker && message.kind === "text" && !webhookView && !hasAttachments && !message.id.startsWith("optimistic-")
                  ? () => onStartEdit(message.id) : undefined,
                onTruncate: !speaker ? truncate : undefined,
                pin: remoteClient || offline ? undefined : { pinned, onToggle: togglePin },
              }),
            ]}
          >
            <ReplyAction own onReply={() => onReply(message)} />
          </MessageActions>
        )}
        <div
          ref={(el) => { own.current.bubble = el; }}
          data-chat-bubble="simple"
          className={cn(
            tabled ? "w-full" : "w-fit",
            !tabled && SIMPLE_BUBBLE_MAX,
            emerging && "turn-answer",
            bigEmoji
              ? EMOJI_ONLY_TEXT
              : user && webhookView
              ? cn("overflow-hidden rounded-[18px] border border-accent/25 bg-card text-ink", SIMPLE_BUBBLE_TEXT)
              : attachmentsOnly || split || tabled || mediaSplit
                ? cn("text-ink", SIMPLE_BUBBLE_TEXT, mediaSplit && "flex flex-col items-start gap-1")
                : user
                  ? cn("whitespace-pre-wrap [overflow-wrap:anywhere] text-ink", SIMPLE_USER_BUBBLE, ownBubbleStyle && "user-bubble-colored antialiased")
                  : SIMPLE_BOT_BUBBLE,
            join && !split && !attachmentsOnly && !tabled && !mediaSplit && joinedCorners(user ? "end" : "start", join),
          )}
          data-emoji-only={bigEmoji ? "" : undefined}
          data-bubble-group={attachmentsOnly || split || tabled || mediaSplit ? "" : undefined}
          data-quotable={user ? undefined : ""}
          data-sending={user && message.id.startsWith("optimistic-") ? t("chat.sending") : undefined}
          style={user && !webhookView && !attachmentsOnly && !bigEmoji ? ownBubbleStyle : undefined}
          data-reacted={reactionsOnBubble ? "" : undefined}
        >
          {replyTarget && (
            <div className="mb-2">
              <ReplyQuote
                message={replyTarget}
                fallbackName={botName}
                compact
                onJump={() =>
                  dispatch({ type: "focusMessage", threadId, messageId: replyTarget.id })
                }
              />
            </div>
          )}
          {user && webhookView ? (
            <div className="min-w-[300px] max-w-[520px]">
              <div className="flex items-center gap-2 border-b border-transparent px-4 py-2.5 text-[12px] font-medium text-ink-secondary">
                <Webhook size={13} />
                <span>{t("chat.webhookTask")}</span>
              </div>
              <div className="chat-text px-4 py-3 whitespace-pre-wrap">{webhookView.task}</div>
              {webhookView.payload && (
                <details className="border-t border-transparent bg-inset/25 px-4 py-2.5 text-[12px] text-ink-secondary">
                  <summary className="cursor-pointer select-none hover:text-ink">{t("chat.viewPayload")}</summary>
                  <pre className="mt-2 max-h-48 overflow-auto rounded-lg border border-transparent bg-black/25 p-3 font-mono text-[11px] leading-relaxed whitespace-pre-wrap text-ink-secondary">{webhookView.payload}</pre>
                </details>
              )}
            </div>
          ) : user ? (
            <>
              {attachments && !imagesAbove && <AttachmentGallery media={message.media} images={attachments.images} files={attachments.files} message={{ threadId, messageId: message.id }} eager={eagerAttachments} align="end" className={!visibleText ? "mb-0" : undefined} />}
              {visibleText && (
                <div className={cn("chat-text", collapsible && "max-h-40 overflow-hidden [mask-image:linear-gradient(to_bottom,black_60%,transparent)]")}>
                  <QuotedText text={visibleText} render={(rest) => <ThreadRefText text={rest} peers={withRefPeers(mentionPeers, message.refs)} />} />
                </div>
              )}
              {message.quickModel && <QuickModelNote model={message.quickModel} />}
              <UserLineNote message={message} />
              {collapsible && (
                <button onClick={() => setExpanded(true)} className="mt-1 text-[13px] text-ink-secondary hover:text-ink pointer-coarse:inline-flex pointer-coarse:min-h-11 pointer-coarse:items-center">
                  {t("chat.showFull")}
                </button>
              )}
              {expanded && (
                <button onClick={() => setExpanded(false)} className="mt-1 text-[13px] text-ink-secondary hover:text-ink pointer-coarse:inline-flex pointer-coarse:min-h-11 pointer-coarse:items-center">
                  {t("chat.showLess")}
                </button>
              )}
            </>
          ) : (
            <MessageBoundary fallbackText={text || t("chat.generatedImage")}>
              {voiceNotes.length > 0 && (
                <div className="flex flex-col gap-1">
                  {voiceNotes.map((note) => (
                    <VoiceNoteBubble key={note.path} attachment={note} />
                  ))}
                </div>
              )}
              {!group && (mediaChips && (generatedPaths.length + linkedFiles.length > 0)
                ? <div data-media-reactions="" className="relative max-w-full">{mediaChips}<AttachmentGallery media={message.media} images={attached.pictures} files={linkedFiles} message={{ threadId, messageId: message.id }} eager={eagerAttachments} /></div>
                : <AttachmentGallery media={message.media} images={attached.pictures} files={linkedFiles} message={{ threadId, messageId: message.id }} eager={eagerAttachments} />)}
              {split ? (
                <ConversationalReply join={join} segments={reply.segments} firstNew={reply.firstNew}
                  renderSegment={(segment) => <ChatMarkdown text={segment.text} sourceStart={segment.start} mentionPeers={mentionPeers} mentionPerson={mentionPerson} message={{ threadId, messageId: message.id }} delivered={group?.delivered} />} />
              ) : tabled && blocks ? (
                <ReplyBlocks blocks={blocks} join={join} tray={botActions}
                  chips={floatReactions && <ReactionChips float threadId={threadId} message={message} bots={bots} align="start" canReact={canReact} />}
                  render={(block) => <ChatMarkdown text={block.text} sourceStart={block.start} mentionPeers={mentionPeers} mentionPerson={mentionPerson} message={{ threadId, messageId: message.id }} delivered={group?.delivered} />} />
              ) : text && mediaSplit ? (
                <div data-chat-bubble="simple" className={cn("w-fit max-w-full", SIMPLE_BOT_BUBBLE, join && joinedCorners("start", join))}><ChatMarkdown text={text} mentionPeers={mentionPeers} mentionPerson={mentionPerson} message={{ threadId, messageId: message.id }} delivered={group?.delivered} /></div>
              ) : text ? (
                <ChatMarkdown text={text} mentionPeers={mentionPeers} mentionPerson={mentionPerson} message={{ threadId, messageId: message.id }} delivered={group?.delivered} />
              ) : null}
              {group && (mediaChips
                ? <div data-media-reactions="" className="relative mt-[26px] max-w-full">{mediaChips}<AttachmentGallery media={message.media} images={group.pictures} files={group.files} message={{ threadId, messageId: message.id }} eager={eagerAttachments} /></div>
                : <AttachmentGallery media={message.media} images={group.pictures} files={group.files} message={{ threadId, messageId: message.id }} eager={eagerAttachments} />)}
            </MessageBoundary>
          )}
          {reactionsOnBubble && <ReactionChips float threadId={threadId} message={message} bots={bots} align={user ? "end" : "start"} canReact={canReact} />}
        </div>
        {!tabled && botActions}
      </div>
      <time dateTime={new Date(message.at).toISOString()} className="chat-row-ts" aria-label={new Date(message.at).toLocaleTimeString()}>{formatTime(message.at)}</time>
      {!floatReactions && <ReactionChips threadId={threadId} message={message} bots={bots} align={user ? "end" : "start"} canReact={canReact} />}
      {user && message.quickReply && (
        <div data-chat-bubble="simple" data-quotable="" className={cn("mt-1 w-fit self-start", SIMPLE_BUBBLE_MAX, SIMPLE_BOT_BUBBLE)}>
          <ChatMarkdown text={message.quickReply} mentionPeers={mentionPeers} mentionPerson={mentionPerson} message={{ threadId, messageId: message.id }} />
        </div>
      )}
    </div>
  );
});

function PeerLabel({ peer }: { peer: PeerLine }) {
  const { bots } = useChatRows();
  const author =
    bots.find((b) => b.id === peer.botId) ?? bots.find((b) => b.name === peer.name);
  const how =
    peer.delivery === "delegate_bot"
      ? t("chat.peer.handedTask")
      : peer.delivery === "start_thread"
        ? t("chat.peer.openedThread")
        : peer.delivery === "coordinate_bots"
          ? t("chat.peer.requested")
          : t("chat.peer.asked");
  return (
    <div className="mb-1 flex items-center gap-1.5 pl-0.5" data-testid="peer-label">
      <BotAvatar
        bot={author ?? { name: peer.name, color: "blue" }}
        state={normalizeState(author?.mascotExpression) ?? "happy"}
        size={16}
        motion="none"
        motionKey={0}
        animated={false}
      />
      <span className="text-[11px] font-medium text-ink-secondary">{peer.name}</span>
      <span className="text-[11px] text-ink-tertiary">· {how}</span>
    </div>
  );
}

const ActivityChip = memo(function ActivityChip({ message, place = "auto" }: { message: Message; place?: EffectivePlace }) {
  const { threadId, cancelTool } = useChatRows(), liveTools = use(LiveToolsContext);
  const tool = message.tool;
  if (!tool) return null;
  const live = liveTools.has(message.id), itemId = tool.itemId;
  return <ToolActivity tool={tool} live={live} place={toolPlace(tool.name, place)} source={{ threadId, messageId: message.id }} onCancel={live && itemId && cancelTool ? () => cancelTool(itemId) : undefined} />;
});

const stableRowKey = (message: Message): string => message.sendId ? `send:${message.sendId}` : message.id;

export function hiddenChatRow(message: Message, botId: string, showToolCalls: boolean): boolean {
  if (message.forModel || message.reaction || isAutoSummaryRow(message) || message.tool?.newSession) return true;
  if (isCancelledTranscriptRow(message) && message.tool?.name !== PERSON_STOPPED_TURN_NAME) return true;
  switch (richRowKind(message)) {
    case "activity":
      return Boolean(message.peerResume) || (!message.dataResult && !isStatusActivity(message) && quietRow(message, showToolCalls));
    case "compaction":
    case "digest":
      return true;
    case "screen":
      return !showToolCalls;
    case "secret":
      return !message.secret;
    case "signin":
      return !message.signIn;
    case "connector":
      return !message.connector;
    case "compacted":
      return !message.compacted;
    case "call":
      return !message.call;
    case "options":
      return Boolean(message.helperFollowup || (settledCardGoes(message) && !showsSettledChange(message.card)));
    case "ui":
      return Boolean(message.ui?.deleted);
    case "widget":
    case "app":
    case "design":
    case "routine.run":
      return false;
    default:
      if (message.document) return false;
      if (message.role === "user" && !peerLine(message) && !peerRequest(message, botId)) return routineStartName(message) !== null;
      return !message.attachments?.length && isPureLeakedBotText(message.text);
  }
}

export const MessagesList = memo(function MessagesList({
  messages,
  transcript,
  lookups,
  place,
  pinnedMessageId,
  today,
  editingId,
  lastBotTextId,
  emergingId,
  canRetryLast,
  engine,
  unreadDividerId,
  unreadDividerFading,
  onStartEdit,
  onCancelEdit,
  onSubmitEdit,
  onRegenerate,
  onReply,
  workingLineAnchorId = null,
}: {
  messages: Message[];
  transcript: Message[];
  lookups: TranscriptLookups;
  place: EffectivePlace;
  pinnedMessageId?: string;
  today: number;
  editingId: string | null;
  lastBotTextId: string | undefined;
  emergingId?: string | null;
  canRetryLast: boolean;
  engine: InstanceInfo | undefined;
  unreadDividerId: string | null;
  unreadDividerFading: boolean;
  onStartEdit: (id: string) => void;
  onCancelEdit: () => void;
  onSubmitEdit: (id: string, text: string) => void;
  onRegenerate: () => void;
  onReply: (message: Message) => void;
  workingLineAnchorId?: string | null;
}) {
  const { botId, threadId, botName, botColor, bots, hasMore, focus, showToolCalls, locale, bubbleStyle, cancelTool, shows, openedAt, dispatch } = useChatRows(), busy = use(ChatBusyContext);
  const folded = use(FoldedNoticesContext);
  const items = useMemo(() => groupTranscript(messages, { advanced: showToolCalls }), [messages, locale, showToolCalls]);
  const linePlace = useMemo(() => ({ botId, titleOf: taskTitles(bots) }), [botId, bots]);
  const lines = useMemo(() => {
    const rows = items.flatMap((item) => item.kind === "message" ? [item.message] : []);
    const lineOf = new Map(rows.map((row) => [row.id, hiddenChatRow(row, botId, showToolCalls) ? null : eventOf(row, linePlace)] as const));
    const runs = linesInARow(rows, (row) => hiddenChatRow(row, botId, showToolCalls) ? "skip" : lineOf.get(row.id) ?? null);
    return { lineOf, runs };
  }, [items, botId, showToolCalls, linePlace]);
  const { traces, details } = useMemo(() => turnExtras(messages), [messages]);
  const newestMessageId = messages.at(-1)?.id;
  let newestUserMessageId: string | undefined;
  for (let i = messages.length - 1; i >= 0 && !newestUserMessageId; i--) {
    if (messages[i]!.role === "user") newestUserMessageId = messages[i]!.id;
  }
  const focusedId = focus && !focus.consumed ? focus.messageId : null;
  const unreadIds = useMemo(() => unreadMessageIds(messages, unreadDividerId), [messages, unreadDividerId]);
  const connectorNoteMessageId = useMemo(() => messages.findLast((one) => one.connector)?.id, [messages]);
  let dividerPlaced = false;
  const layout = useMemo(() => simpleRowLayout(items, { botId, showToolCalls, unreadIds }), [items, unreadIds, showToolCalls, botId]);
  const joins = useMemo(() => {
    if (!workingLineAnchorId) return layout.joins;
    const at = items.findIndex((item) => item.kind === "message" && item.message.id === workingLineAnchorId);
    return at < 0 ? layout.joins : layout.joins.map((join, index) => index === at ? { ...join, below: true } : join);
  }, [layout, items, workingLineAnchorId]);
  const dividerAbove = (rows: readonly Message[]) => {
    if (!unreadIds || dividerPlaced || !rows.some((row) => unreadIds.has(row.id))) return null;
    dividerPlaced = true;
    return <NewMessagesDivider fading={unreadDividerFading} tint={bubbleStyle ? `var(--identity-${botColor})` : undefined} grokTint={botColor ? grokAccentText(botColor) : undefined} />;
  };
  const bubbleUnder = (m: Message, text: string) => (
    <Bubble message={{ ...m, text }} editing={false} pinned={m.id === pinnedMessageId} onStartEdit={onStartEdit} onCancelEdit={onCancelEdit} onSubmitEdit={onSubmitEdit} onReply={onReply} underItsLine />
  );
  const lineRow = (m: Message, line: EventLine) => {
    if (line.signIn && m.tool?.setup === true) return null;
    if (statusActivity(m)?.kind === "notice" && (m.tool?.rescue || folded.has(m.id))) return null;
    const said = line.opens?.kind !== "message" ? null
      : m.compacted ? m.compacted.summary?.trim() ?? ""
      : m.role === "user" ? threadMail(m, linePlace)?.body ?? peerLine(m)?.body ?? "" : m.text ?? "";
    const behind = said === null ? undefined
      : m.compacted ? <div data-chat-bubble="simple" className={cn(SIMPLE_BOT_BUBBLE, "max-w-full self-start text-start [overflow-wrap:anywhere]")}><div className="chat-text"><ChatMarkdown text={said} /></div></div>
      : bubbleUnder(m, said);
    const beside = line.pickModel ? <button type="button" onClick={() => openBotSettings(dispatch, "model", { botId: m.from?.botId ?? botId })} className={LINE_ACTION}>{t("chat.refused.pickModel")}</button>
      : line.signIn ? <SignInBeside />
      : m.tool?.partial && m.id === lookups.retryableId && canRetryLast ? <button type="button" onClick={onRegenerate} className={LINE_ACTION}><RefreshCw size={12} aria-hidden="true" /> {t("chat.retry")}</button>
      : undefined;
    return <EventRow line={line} botId={botId} behind={behind} beside={beside} data-line-of={m.id} />;
  };
  return (
    <>
      {items.map((item, i) => {
        const previous = items[i - 1];
        const prev = previous && (previous.kind === "message" ? previous.message : previous.messages.at(-1));
        const first = item.kind === "message" ? item.message : item.messages[0];
        const stamp = needsStamp(prev, first) && <DaySeparator at={first.at} today={today} prev={prev} next={first} />;
        const dividerRow = dividerAbove(item.kind === "message" ? [item.message] : item.messages);
        if (item.kind === "turn" || item.kind === "run") {
          if (!showToolCalls) return dividerRow && <div key={item.id} className="contents">{dividerRow}</div>;
          const forceOpen = item.messages.some((step) => step.id === focusedId);
          const steps = item.messages.map((step) => <div key={step.id} className="contents" data-mid={step.id}><ActivityChip message={step} place={place} /></div>);
          return (
            <div key={item.id} className="contents">
              {dividerRow}
              {stamp}
              {item.kind === "turn"
                ? <AdvancedTurn turnId={item.turnId} messages={item.messages} label={item.label} startedAt={item.startedAt} unended={item.unended} threadId={threadId} forceOpen={forceOpen} trace={shows.trace ? traces.get(item.turnId) : undefined} cancelTool={cancelTool} />
                : <ActivityRun messages={item.messages} forceOpen={forceOpen}>{steps}</ActivityRun>}
            </div>
          );
        }
        const m = item.message;
        const row = (() => {
          if (hiddenChatRow(m, botId, showToolCalls)) return null;
          const run = lines.runs.get(m);
          if (run === "joined") return null;
          if (run) return <EventRow line={run.line} botId={botId} data-line-of={m.id} behind={run.rows.map((one) => <div key={one.id} className="contents" data-mid={one.id}>{lineRow(one, lines.lineOf.get(one.id)!)}</div>)} />;
          const line = lines.lineOf.get(m.id);
          if (line) return lineRow(m, line);
          switch (richRowKind(m)) {
            case "secret":
              return m.secret ? <SecretRequestCard botId={botId} color={botColor} threadId={threadId} message={m} /> : null;
            case "signin":
              return m.signIn ? <SignInRequestCard botId={botId} botName={botName} color={botColor} threadId={threadId} message={m} /> : null;
            case "connector":
              return m.connector ? <ConnectorCard botId={botId} color={botColor} threadId={threadId} message={m} hideNote={m.id !== connectorNoteMessageId} /> : null;
            case "options":
              if (m.card && settledCardGoes(m)) return showsSettledChange(m.card) ? <SettledChangeEvent bot={{ name: botName }} message={m} threadId={threadId} /> : null;
              return optionsCardRow({ message: m, transcript, botId, botName, botColor: bots.find((one) => one.id === m.inbox?.from.botId)?.color ?? botColor, threadId, asker: bots.find((one) => one.id === (m.inbox?.from.botId ?? botId)) });
            case "widget":
            case "app":
            case "ui":
            case "design":
              return <RichMessageRow botId={botId} botName={botName} threadId={threadId} message={m} isArriving={m.at > openedAt} />;
            case "routine.run":
              return <RoutineRunRow message={m} botId={botId} />;
            case "call":
              return m.call ? <CallRecordRow message={m} transcript={transcript} botName={botName} threadId={threadId} busy={busy} hasMore={hasMore} /> : null;
            case "activity": {
              if (m.dataResult) return <DataResultChip message={m} />;
              if (m.tool && failedTurnCause(m.tool.name) !== null) {
                return (
                  <FailedTurnRow
                    tool={m.tool}
                    engine={engine}
                    botId={botId}
                    threadId={threadId}
                    onRetry={m.id === lookups.retryableId && canRetryLast ? onRegenerate : undefined}
                  />
                );
              }
              return <ActivityChip message={m} place={place} />;
            }
            case "screen":
              return <ScreenFrame threadId={threadId} message={m} />;
            default: {
              if (m.document) return <DocumentCard message={m} threadId={threadId} />;
              return (
                <Bubble
                  message={m}
                  emerging={m.id === emergingId}
                  eagerAttachments={m.id === newestMessageId || m.id === newestUserMessageId}
                  joinAbove={joins[i]?.above}
                  joinBelow={joins[i]?.below}
                  editing={editingId === m.id}
                  pinned={m.id === pinnedMessageId}
                  versions={lookups.editVersions(m)}
                  onStartEdit={onStartEdit}
                  onCancelEdit={onCancelEdit}
                  onSubmitEdit={onSubmitEdit}
                  onRegenerate={m.id === lastBotTextId && !m.automation ? onRegenerate : undefined}
                  replyTarget={lookups.replyTarget(m)}
                  onReply={onReply}
                />
              );
            }
          }
        })();
        if (!row) return dividerRow && <div key={m.id} className="contents">{dividerRow}</div>;
        return (
          <div key={stableRowKey(m)} className="contents" data-mid={m.id} data-tuck={layout.tucks[i] ? "" : undefined}>
            {dividerRow}
            {stamp}
            {m.inbox && <InboxCaption message={m} />}
            {asksPerson(m) ? <OffWhileOffline>{row}</OffWhileOffline> : row}{(shows.model || shows.usage || shows.timing) && details.has(m.id) && <ReplyDetails digest={details.get(m.id)!} model={shows.model} usage={shows.usage} timing={shows.timing} modelLabel={shows.modelLabel} />}{m.inbox?.answers && <InboxAnswers message={m} />}{m.inbox && <InboxCardSlot threadId={threadId} messageId={m.id} />}{m.setupOffer && <OffWhileOffline><SetupOffer botId={botId} threadId={threadId} message={m} transcript={transcript} /></OffWhileOffline>}
          </div>
        );
      })}
    </>
  );
});

function SignInBeside() {
  const [connecting, setConnecting] = useState(false);
  return <>
    <button type="button" onClick={() => setConnecting(true)} className={LINE_ACTION}>{t("chat.notice.signIn")}</button>
    {connecting && <ConnectAiDialog tested={null} onClose={() => setConnecting(false)} />}
  </>;
}
