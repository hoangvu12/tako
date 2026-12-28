import { cueMascot } from "@/components/atoms/tako/mascot-events";
import { useDictation } from "@/lib/dictation/use-dictation"; import { useDictationKeys } from "@/lib/dictation/use-dictation-keys";
import { serviceForTakesHere, useThisDeviceTake } from "@/lib/dictation/this-device";
import { useVoicePrefs } from "@/lib/voice-input/prefs";
import { closesOnBack } from "@/mobile/Sheet";
import { memo, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type SetStateAction } from "react";
import { useStore, visibleMessages, currentTaskBot, type Bot, type InstanceInfo, type Message } from "@/state/store";
import { cn } from "@/lib/cn";
import { usePhoneLayout } from "@/lib/use-media-query";
import { phoneOffline } from "@/mobile/network";
import { useMenuMotion, useRoomHeldFromFirstWait } from "@/components/molecules/MenuMotion";
import { ELEVATED_FLOAT } from "@/components/atoms/elevated";
import { activeLocale, t } from "@/lib/i18n";
import { imeComposing, sendKeyLabel, sendsMessage, useSendKey } from "@/lib/send-key";
import { phoneApp } from "@/lib/store-app";
import { alternateSend, useFollowUpDefault } from "@/lib/follow-up"; import { sentFollowUp, type FollowUp } from "../../../../../../packages/shared/follow-up";
import {
  draftRevision,
  appendDraftAttachments,
  changeDraftAttachmentPending,
  editFailedComposerSend,
  forgetFailedComposerSend,
  markDraftEdited,
  prependComposerDraft,
  recoverFailedComposerSend,
  rememberFailedComposerSend,
  restoredSendId,
  restoredRequestText,
  useComposerDraft,
  useComposerChannelMode,
  useDraftAttachmentPending,
  useFailedComposerSends,
  type ComposerSendSnapshot,
  type FailedComposerSend,
} from "@/lib/drafts";
import { useOfferedComposerFiles } from "@/lib/composer-offers";
import { MentionMenu, type MentionChoice } from "./MentionMenu";
import { SlashCommandMenu } from "./SlashCommandMenu";
import { MentionTextarea } from "./MentionTextarea";
import { ComposerAttachments, ComposerAttachmentStrip, pathForFile } from "./ComposerAttachments"; import { ComposerFailedSends, ComposerMarksNotSent } from "./ComposerFailedSends"; import { AttachNoticeCard, PickProblemCard, useComposerFilePickers } from "./ComposerFilePickers";
import { PointedChips } from "@/components/organisms/mini-apps/PointedChips"; import { SetupRequestChip, setupRequestPlaceholder } from "@/components/organisms/message-cards/SetupOffer";
import { pointedChips, takePointedChips } from "@/lib/pointed-chips"; import { canvasInView } from "@/components/organisms/designs/picks";
import { useOnCall } from "@/lib/call";
import {
  appendPastedText,
  attachmentUnsent,
  clipboardHasImages,
  clipboardImageFiles,
  composeMessage,
  composerShouldRefocus,
  composerTakesFocusOnOpen,
  imageBytesLeft, imageSentAsFile, imageSlotsLeft,
  replyTargetTakesFocus,
  isImageFile, isLongPaste,
  optimisticImageAttachment,
  attachedPaste, attachmentBackspaced, pasteAttachment,
  pastedTextFile,
  pendingFileAttachment,
  type Attachment,
  type FileAttachment,
  type PasteAttachment,
} from "@/lib/composer-attachments";
import { attachNotice, imagesAsFilesNotice, imagesThatFit, intakeFiles, uploadFailure, type AttachNotice } from "@/lib/intake-files";
import { removePlacedAttachment, retryPlacedUpload, sendPlacedUpload } from "@/lib/placed-upload";
import { takeMarkedPictures } from "@/lib/unsent-marks";
import { composerPlaceholder, pendingQuestion, sendLabels, SIMPLE_COMPOSER, SIMPLE_CONTROL, slotColors } from "./composer-simple"; import { ComposerSendButton, ComposerStopButton, FollowUpKeyHint } from "./ComposerSendButton"; import { Icon } from "@/components/atoms/icons/Icon";
import { ComposerResizeEdge } from "./ComposerResizeEdge"; import { fieldHeightStyle, useComposerFieldHeight } from "@/lib/composer-dock";
import { ApprovalDock, useShownApproval } from "@/components/organisms/message-cards/ApprovalPager";
import { approvalsByPlace } from "@/components/organisms/message-cards/PendingApproval";
import { ComposerPlusMenu, GoalToggle } from "./ComposerPlusMenu";
import { X } from "@/icons";
import { PhonePlus } from "./PhonePlus";
import { useTypedYes } from "./use-typed-yes";
import { useHintFits, usePillHeight, useSlideOnChange, useStackedField } from "./composer-wrap";
import "@/styles/composer.css";
import { ComposerReplyStrip, ComposerSelectionQuote } from "@/components/organisms/chat/ReplyQuote";
import { SelectionAskPill } from "@/components/organisms/chat/SelectionAskPill";
import { setSelectionQuote, useSelectionQuote, withSelectionQuote } from "@/lib/selection-quote";
import { ComposerContextRing } from "./ComposerContextRing"; import { ComposerResendNotice } from "./ComposerResendNotice";
import { useSendHold } from "./use-send-hold";
import { useSlotHandoff } from "./use-slot-handoff";
import { BoxCallButton } from "./BoxCallButton"; import { BoxMic } from "./BoxMic"; import { BoxTroubleLine } from "./BoxTroubleLine";
import { NotesWaitingLine, useNotesIntake } from "./NotesWaiting"; import { looksLikeNotes, notesInFiles } from "@/lib/assistant-notes";
import { escapeCancelsReply } from "@/lib/replies";
import { useKeyGate } from "./ComposerKeyWarning"; import { withoutKey } from "@/lib/composer-secret"; import { applyTextEdit, markdownKeyEdit, markdownKeyOf } from "@/lib/composer-markdown";
import { useStopPress } from "@/lib/stop-turn";
import { useThreadRefs } from "@/components/organisms/chat/ThreadRefs";
import {
  QueuedComposerMessages,
  composerCanSteerQueuedMessages,
} from "./ComposerQueuedMessages";
import { StartedWorkCard, useStartedWorkJoined } from "@/components/organisms/chat/StartedWork";
import { voiceCallsEnabled, skillAuthoringEnabled, composerStopEnabled } from "@/lib/feature-flags";
import { mentionChoicesForQuery, mentionQueryAt } from "@/lib/mentions"; import { mentionPicksFor, refsForSend, restoreMentionPicks, restoreRefPicks } from "@/lib/mention-picks"; import { useCardMention, useRefMentions } from "@/lib/mention-refs";
import { serializeThreadRefs, threadTokenFromPaste, threadTokenSpacing } from "@/lib/thread-refs";
import {
  composerSlashTrigger,
  goalTextFromComposer,
  inlineSlashCommand,
  replaceComposerSlashTrigger,
  skillSlashCommands,
  slashMenuRows,
  type ComposerSlashCommand,
} from "@/lib/composer-commands";
import { useSlashSkills } from "@/lib/use-slash-skills";
import { botCommandText } from "@/lib/bot-button";
import { useAskOnBotDevice } from "@/components/organisms/app-frame/AskConfirm";
import { chatCommandRows, ranAsChatCommand, startChatOver } from "@/lib/composer-chat-commands";
import { openCompactableChat } from "@/lib/thread-compaction";
import { randomUuid } from "@/lib/random-uuid";
import { noteSendLaunch } from "@/components/organisms/chat/bubble-entrance";

const supportsAgents = (instances: InstanceInfo[], candidate?: Bot) =>
  Boolean(candidate && instances.find((instance) => instance.instanceId === candidate.modelSelection.instanceId)?.capabilities?.agentsMcp);

interface ComposerDraftSnapshot extends ComposerSendSnapshot {
  reply: Message | null;
  quote: string | null;
}

type SlotGlyph = "waveform" | "arrow-up" | "stop";
export { SEND_HOLD_MAX_MS } from "./use-send-hold";

function SlotGlyphGhost({ glyph, ink }: { glyph: SlotGlyph; ink: string }) {
  return (
    <span aria-hidden="true" data-composer-glyph-ghost className="pointer-events-none absolute bottom-0 right-0 z-[1] flex size-7 items-center justify-center" style={{ color: ink }}>
      {glyph === "stop" ? <span aria-hidden className="composer-glyph-out block size-[10px] rounded-[2.5px] bg-current" /> : <Icon name={glyph} variant="filled" size={16} className="composer-glyph-out" />}
    </span>
  );
}

export const Composer = memo(function Composer({
  bot: profile,
  onEditLast,
  replyTo,
  onClearReply,
  onConsumeReply,
  onRestoreReply,
  invitation,
}: {
  bot?: Bot;
  onEditLast?: () => void;
  replyTo?: Message | null;
  onClearReply?: () => void;
  onConsumeReply?: () => void;
  onRestoreReply?: (message: Message, threadId: string) => void;
  invitation?: string;
}) {
  const bot = profile ? currentTaskBot(profile) : undefined;
  const locked = Boolean(bot?.awaitingThreadSnapshot);
  const { state, dispatch } = useStore();
  const askConfirm = useAskOnBotDevice();
  const { threads, currentBotId } = useThreadRefs();
  // On a phone the composer is a dock: a round + (attach and every other tool), then one pill with the field and the mic.
  const singleRow = usePhoneLayout();
  // On a wider screen: one pill holding a round +, the field, the mic and one round button in the bot's colour.
  const simpleDock = !singleRow;
  // a software keyboard has no shift to hold for a new line, so a phone's return adds one and Send sends
  const storedSendKey = useSendKey(); const sendKey = phoneApp() ? "mod-enter" : storedSendKey; const followUpDefault = useFollowUpDefault();
  const sendLabel = sendKeyLabel(sendKey);
  const threadId = bot?.threadId ?? "";
  const busy = Boolean(bot?.busy);
  const steerInstanceId = bot?.modelSelection.instanceId;
  const canSteer =
    state.instances.find((i) => i.instanceId === steerInstanceId)?.capabilities?.queueing === true;
  const asks = approvalsByPlace(bot ? visibleMessages(bot) : []), shownApproval = useShownApproval(asks.docked, threadId, bot?.id), approval = shownApproval.shown;
  const blocking = Boolean(approval);
  const busyName = bot?.name ?? t("composer.busy.theBot");
  const draftThreadId = bot?.threadId;
  const draftId = `bot:${bot?.id ?? ""}:${draftThreadId ?? ""}`;
  const [text, setText, attachments, setAttachments] = useComposerDraft(
    draftId,
    bot ? `bot:${bot.id}` : undefined,
  );
  const attachmentPending = useDraftAttachmentPending(draftId);
  const unsentUpload = attachments.some((attachment) => attachment.kind !== "paste" && attachment.uploading);
  const failedSends = useFailedComposerSends(draftId); const picks = mentionPicksFor(draftId);
  const [channelMode, setChannelMode] = useComposerChannelMode(draftId);
  const { noteInput, allows: typedYesAllows } = useTypedYes({ pending: approval ?? asks.inChat, threadId, botId: bot?.id, draftId, text });
  const editText = useCallback(
    (next: string) => {
      markDraftEdited(draftId);
      setText(next);
    },
    [draftId, setText],
  );
  const editAttachments = useCallback(
    (next: SetStateAction<Attachment[]>) => {
      markDraftEdited(draftId);
      setAttachments(next);
    },
    [draftId, setAttachments],
  );
  const restoreDraft = useCallback(
    (sent: ComposerDraftSnapshot) => {
      if (recoverFailedComposerSend(sent) === "restored") {
        restoreMentionPicks(sent.draftId, sent.mentions); restoreRefPicks(sent.draftId, sent.refs); if (sent.reply) onRestoreReply?.(sent.reply, sent.threadId);
        if (sent.quote) setSelectionQuote(sent.draftId, sent.quote);
      }
    },
    [onRestoreReply],
  );
  const addAttachments = useCallback(
    (next: Attachment[]) => appendDraftAttachments(draftId, next),
    [draftId],
  );
  const removeAttachment = useCallback((id: string) => removePlacedAttachment(draftId, id, draftThreadId), [draftId, draftThreadId]);
  const displayPasteInChatBox = useCallback(
    function displayPasteInChatBox(attachment: PasteAttachment) {
      const nextText = appendPastedText(text, attachment.text);
      editText(nextText);
      editAttachments((prev) => prev.filter((a) => a.id !== attachment.id));
      setCaret(nextText.length);
      setDismissedAt(null);
      requestAnimationFrame(() => {
        const input = inputRef.current;
        if (!input) return;
        input.focus();
        input.setSelectionRange(nextText.length, nextText.length);
      });
    },
    [text, editText, editAttachments],
  );
  const phone = phoneApp(), onCall = useOnCall();
  const thisDevice = useThisDeviceTake(), dictateThrough = useVoicePrefs().dictateThrough;
  const take = useDictation({
    draftId, text, service: serviceForTakesHere(dictateThrough, state.config?.voice?.dictationThrough ?? null, thisDevice !== null), thisDevice, blocked: onCall !== null,
    selection: () => { const input = inputRef.current; return input ? { start: input.selectionStart, end: input.selectionEnd } : { start: text.length, end: text.length }; },
    onText: (next, at) => { editText(next); setCaret(at); requestAnimationFrame(() => inputRef.current?.setSelectionRange(at, at)); },
  });
  const dictating = take.phase !== "idle", hearing = take.phase === "starting" || take.phase === "listening";
  // Send while talking: the heard words land first, then this render's successor sends them
  const [sendAfterVoice, setSendAfterVoice] = useState<{ followUp: FollowUp | undefined } | null>(null);
  const micButtonRef = useRef<HTMLButtonElement>(null);
  const [caret, setCaret] = useState(0);
  const shellRef = useRef<HTMLDivElement>(null);
  const [highlight, setHighlight] = useState(0);
  const [dismissedAt, setDismissedAt] = useState<number | null>(null);
  const [dismissedSlashAt, setDismissedSlashAt] = useState<number | null>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const [attachmentNotice, setAttachmentNotice] = useState<AttachNotice | null>(null); const [attachmentFlash, setAttachmentFlash] = useState<{ id: string; at: number } | null>(null);
  const takeNotes = useNotesIntake();
  const draggedHeight = useComposerFieldHeight(), fieldHeight = simpleDock ? draggedHeight : null;
  const [resizing, setResizing] = useState(false);
  const stacked = useStackedField(inputRef, !singleRow || phone, text, simpleDock) || (simpleDock && (attachments.length > 0 || fieldHeight !== null));
  // grok's expanded composer: the text above the buttons, attachments or a reply strip; corners and height change together
  const quote = useSelectionQuote(draftId);
  const clearQuote = () => { markDraftEdited(draftId); setSelectionQuote(draftId, null); refocusInput(); };
  const askAboutSelection = (words: string) => {
    const shell = shellRef.current;
    if (!shell || shell.getClientRects().length === 0) return;
    markDraftEdited(draftId);
    setSelectionQuote(draftId, words);
    requestAnimationFrame(() => {
      const input = inputRef.current;
      if (!input || input.disabled) return;
      input.focus();
      input.setSelectionRange(input.value.length, input.value.length);
    });
  };
  const multiline = simpleDock && (stacked || Boolean(replyTo) || Boolean(quote) || Boolean(take.problem));
  const [composing, setComposing] = useState(false);
  const pillContentRef = useRef<HTMLDivElement>(null);
  const pillHeight = usePillHeight(shellRef, pillContentRef, simpleDock, multiline, composing || resizing), joinedPanel = useStartedWorkJoined(threadId);
  useSlideOnChange(() => inputRef.current?.parentElement, stacked, simpleDock);
  const [dragOver, setDragOver] = useState(false);
  const draftIdRef = useRef(draftId);
  draftIdRef.current = draftId;
  const caretRef = useRef(0);
  caretRef.current = caret;
  const refocusInput = useCallback(() => {
    requestAnimationFrame(() => {
      const input = inputRef.current;
      if (!input || input.disabled || !composerShouldRefocus(document.activeElement, input)) return;
      const at = Math.min(caretRef.current, input.value.length);
      input.focus();
      input.setSelectionRange(at, at);
    });
  }, []);
  // Touch screens are skipped: focusing there pops the on-screen keyboard over the conversation.
  useEffect(() => {
    if (window.matchMedia?.("(hover: none) and (pointer: coarse)").matches) return;
    const frame = requestAnimationFrame(() => {
      const input = inputRef.current;
      if (!input || input.disabled || !composerTakesFocusOnOpen(document.activeElement, input)) return;
      input.focus();
      input.setSelectionRange(input.value.length, input.value.length);
    });
    return () => cancelAnimationFrame(frame);
  }, []);
  const replyToId = replyTo?.id ?? null;
  const focusedReplyRef = useRef(replyToId);
  useEffect(() => {
    const previous = focusedReplyRef.current;
    focusedReplyRef.current = replyToId;
    if (!replyTargetTakesFocus(previous, replyToId)) return;
    if (window.matchMedia?.("(hover: none) and (pointer: coarse)").matches) return;
    const frame = requestAnimationFrame(() => {
      const input = inputRef.current;
      if (!input || input.disabled || !composerTakesFocusOnOpen(document.activeElement, input)) return;
      input.focus();
      input.setSelectionRange(input.value.length, input.value.length);
    });
    return () => cancelAnimationFrame(frame);
  }, [replyToId]);
  const mentionListRef = useRef<HTMLDivElement>(null);
  const commandListRef = useRef<HTMLDivElement>(null);

  const botSupportsImages = (candidate?: Bot) =>
    Boolean(
      candidate &&
        state.instances.find((i) => i.instanceId === candidate.modelSelection.instanceId)?.capabilities?.images,
    );
  const typedGoalText = goalTextFromComposer(text);
  const effectiveText = typedGoalText ?? text;
  const effectiveChannelMode = typedGoalText !== null ? "goal" : channelMode;
  const engineSupportsImages = botSupportsImages(bot);

  const slash = composerSlashTrigger(text, caret);
  const locale = activeLocale();
  const { skills: slashSkills, isWaiting: waitsForSlashSkills, failed: slashSkillsFailed, askAgain: askForSlashSkills } = useSlashSkills(bot, threadId, Boolean(slash) && slash?.start !== dismissedSlashAt);
  const canLearn = skillAuthoringEnabled(state.config) && supportsAgents(state.instances, bot);
  // the other AI tools' skills wait behind one More row for each / typed
  const [slashMoreAt, setSlashMoreAt] = useState<number | null>(null);
  const slashMoreOpen = slash !== null && slashMoreAt === slash.start;
  const compactableTask = openCompactableChat(bot);
  const builtInCommands = useMemo(() => {
    const available: ComposerSlashCommand[] = [];
    available.push({
      kind: "command",
      id: "goal",
      label: "/goal",
      description: t("composer.command.goalBotDesc"),
    });
    if (canLearn) {
      available.push({
        kind: "command",
        id: "learn",
        label: "/learn",
        description: t("composer.command.learnDesc"),
      });
    }
    if (supportsAgents(state.instances, bot)) available.push({
      kind: "command",
      id: "setup",
      label: "/setup",
      description: t("composer.command.setupDesc"),
    });
    if (bot) available.push(...chatCommandRows(Boolean(compactableTask)));
    return available;
  }, [bot, compactableTask, canLearn, state.instances, locale]);
  const commandCandidates = useMemo(() => {
    if (!slash || slash.start === dismissedSlashAt) return [];
    // Built-in commands only work at the start of a message; skills can be named anywhere.
    const rows = slashMenuRows(slash.start === 0 ? builtInCommands : [], skillSlashCommands(slashSkills), slash.query, slashMoreOpen, () => ({
      label: t("composer.commands.more"), description: t("composer.commands.moreHint"),
    }));
    return slashSkillsFailed && !slash.query ? [...rows, { kind: "retry" as const, id: "retry" as const, label: t("appSkills.loadFailed"), description: t("common.tryAgain") }] : rows;
  }, [slash, dismissedSlashAt, builtInCommands, locale, slashSkills, slashSkillsFailed, slashMoreOpen]);
  const commandPickerOpen = commandCandidates.length > 0;
  // a built-in command at the start of the field stays plain text, in the bot's colour, with its hint after it while its argument is empty
  const inlineCommand = useMemo(() => {
    const found = inlineSlashCommand(text, builtInCommands.flatMap((command) => command.kind === "command" ? [command.id] : []));
    if (!found) return undefined;
    const hintKey = found.id === "new" || found.id === "clear" ? null : `composer.commandHint.${found.id}` as const;
    return { end: found.end, color: botCommandText(bot?.color ?? "green"), hint: found.hint && hintKey ? t(hintKey) : null };
  }, [text, builtInCommands, bot?.color, locale]);

  const mention = mentionQueryAt(text, caret); const { picks: refPicks, labels: refLabels, choices: refRows, enterGate, isWaitingForFiles, filesFailed, askForFiles } = useRefMentions({ draftId, threadId, folder: bot?.cwd ?? undefined, query: mention && mention.start !== dismissedAt ? mention.query : null, messages: bot ? visibleMessages(bot) : undefined, names: state.bots.map((one) => one.name), threads }); useCardMention(threadId, (ref) => { const next = `${text}${text && !/\s$/.test(text) ? " " : ""}@${ref.label} `; refPicks.pick(ref); editText(next); setCaret(next.length); setDismissedAt(next.lastIndexOf("@")); requestAnimationFrame(() => { inputRef.current?.focus(); inputRef.current?.setSelectionRange(next.length, next.length); }); });
  const candidates = useMemo(() => {
    if (!mention || mention.start === dismissedAt) return [];
    const pool: MentionChoice[] = state.bots
          .filter((member) => member.id !== bot?.id && !member.hidden && !member.sidebarHidden)
          .map((member) => ({ id: member.id, name: member.name, bot: member }));
    const rows = [...mentionChoicesForQuery(pool, mention.query), ...refRows];
    return filesFailed && !mention.query ? [...rows, { id: "retry-files", name: t("documents.error.list"), retriesFiles: true as const }] : rows;
  }, [mention, dismissedAt, state.bots, bot?.id, refRows, filesFailed, locale]);
  const mentionPickerOpen = candidates.length > 0;
  const commandMotion = useMenuMotion(commandPickerOpen);
  const mentionMotion = useMenuMotion(mentionPickerOpen);
  const commandsHoldRoom = useRoomHeldFromFirstWait(commandMotion.shown, waitsForSlashSkills) && (waitsForSlashSkills || !slash?.query);
  const mentionsHoldRoom = useRoomHeldFromFirstWait(mentionMotion.shown, isWaitingForFiles) && (isWaitingForFiles || !mention?.query);

  useEffect(
    () => setHighlight(0),
    [mention?.start, mention?.query, slash?.start, slash?.query],
  );

  useEffect(() => {
    if (!commandPickerOpen) return;
    setHighlight((current) => Math.min(current, commandCandidates.length - 1));
  }, [commandCandidates.length, commandPickerOpen]);

  useEffect(() => {
    if (!commandPickerOpen) return;
    commandListRef.current
      ?.querySelector<HTMLElement>(`[data-command-index="${highlight}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [highlight, commandPickerOpen]);

  useEffect(() => {
    if (!mentionPickerOpen) return;
    mentionListRef.current
      ?.querySelector<HTMLElement>(`[data-mention-index="${highlight}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [highlight, mentionPickerOpen]);

  const pickMention = (peer: MentionChoice) => {
    if (!mention) return;
    if (peer.retriesFiles) { void askForFiles(); return; }
    const after = text.slice(caret);
    const next = `${text.slice(0, mention.start)}@${peer.name} ${after}`;
    if (peer.ref) refPicks.pick(peer.ref.value); else picks.pick(peer); editText(next);
    const newCaret = mention.start + peer.name.length + 2;
    setCaret(newCaret);
    setDismissedAt(mention.start);
    requestAnimationFrame(() => {
      inputRef.current?.focus();
      inputRef.current?.setSelectionRange(newCaret, newCaret);
    });
  };

  const pickCommand = (command: ComposerSlashCommand | undefined) => {
    if (!slash || !command) return;
    // More opens in place: the highlight stays on its row, now the first of the other tools' skills
    if (command.kind === "retry") { void askForSlashSkills(); return; } if (command.kind === "more") { setSlashMoreAt(slash.start); return; } if (command.kind === "command" && command.id === "clear" && !text.slice(slash.end).trim()) { setDismissedSlashAt(slash.start); if (bot) startChatOver(askConfirm, bot.id, threadId, dispatch, clearField); return; }
    const spaceAfter = /^\s/.test(text.slice(slash.end)) ? "" : " ";
    const replacement = command.kind === "skill" ? `${command.label}${spaceAfter}`
      : command.id === "goal" ? "/goal " : command.id === "learn" ? "/learn " : command.id === "setup" ? "/setup " : command.id === "compact" ? "/compact " : command.label;
    const next = replaceComposerSlashTrigger(text, slash, replacement);
    editText(next.text);
    setCaret(next.caret);
    setDismissedSlashAt(slash.start);
    setChannelMode("chat");
    requestAnimationFrame(() => {
      inputRef.current?.focus();
      inputRef.current?.setSelectionRange(next.caret, next.caret);
    });
  };

  const pendingCount = (state.pendingQueued[threadId] ?? []).length;
  const queuedMessages = state.pendingQueued[threadId] ?? [];
  const canSteerQueued = composerCanSteerQueuedMessages(
    busy,
    locked,
    pendingCount,
    blocking,
  );
  const [steering, setSteering] = useState(false);
  const interruptTurn = () => {
    if (bot) dispatch({ type: "interrupt", botId: bot.id, threadId });
  };
  const queueHeadId = queuedMessages.find((item) => !item.runsAlone)?.queueId;
  const steerQueued = () => {
    if (!queueHeadId) return;
    setSteering(true);
    const settle = () => setSteering(false);
    if (bot && canSteer) {
      dispatch({ type: "steerQueued", botId: bot.id, threadId, queueId: queueHeadId, onError: settle, onSettled: settle });
    } else if (bot) {
      dispatch({ type: "interrupt", botId: bot.id, threadId, onError: settle });
    }
  };
  useEffect(() => setSteering(false), [threadId, queueHeadId]);
  // Only a confirmed removal hands the words back, so a message that already drained into a turn is never resent.
  const editQueued = (queueId: string) => {
    const queued = queuedMessages.find((item) => item.queueId === queueId);
    if (!queued) return;
    const targetDraftId = draftId;
    const onCancelled = () => {
      const words = queued.text;
      if (words) prependComposerDraft(targetDraftId, words);
      if (targetDraftId !== draftIdRef.current) return;
      requestAnimationFrame(() => {
        const input = inputRef.current;
        if (!input) return;
        input.focus();
        input.setSelectionRange(words.length, words.length);
      });
    };
    if (bot) dispatch({ type: "cancelQueued", botId: bot.id, threadId, queueId, onCancelled });
  };
  useEffect(() => {
    if (!busy || pendingCount === 0) {
      setSteering(false);
      return;
    }
    if (!steering) return;
    const timeout = window.setTimeout(() => setSteering(false), 20_000);
    return () => window.clearTimeout(timeout);
  }, [busy, pendingCount, steering]);
  const uploadImage = useCallback(async (file: File): Promise<Attachment | null> => {
    const optimistic = optimisticImageAttachment(file);
    if (!optimistic) return null;
    appendDraftAttachments(draftId, [optimistic]);
    await sendPlacedUpload(draftId, optimistic, file, draftThreadId);
    return null;
  }, [draftId, draftThreadId]);
  const uploadFile = useCallback(async (file: File): Promise<FileAttachment | "placed" | null> => {
    const pending = pendingFileAttachment(file);
    if (!pending) return null;
    appendDraftAttachments(draftId, [pending]);
    await sendPlacedUpload(draftId, pending, file, draftThreadId);
    return "placed";
  }, [draftId, draftThreadId]);
  const retryUpload = useCallback((id: string) => {
    const failed = attachments.find((attachment) => attachment.id === id);
    if (!failed || failed.kind === "paste") return;
    changeDraftAttachmentPending(draftId, true);
    void retryPlacedUpload(draftId, failed, draftThreadId)
      .catch((error: unknown) => setAttachmentNotice(attachNotice([uploadFailure(failed.name, error)])))
      .finally(() => changeDraftAttachmentPending(draftId, false));
  }, [attachments, draftId, draftThreadId]);
  const pickFiles = async (picked: ArrayLike<File> | null) => {
    if (!picked?.length) return;
    let files = Array.from(picked);
    // a notes file from another AI comes in as notes, never as an attachment
    const notes = await notesInFiles(files);
    if (notes) {
      takeNotes(notes.text, undefined, "drop", bot?.id);
      files = files.filter((file) => !notes.names.includes(file.name));
      if (!files.length) return;
    }
    changeDraftAttachmentPending(draftId, true);
    try {
      const { attachments: added, notice } = await intakeFiles(files, {
        allowImages: engineSupportsImages,
        getPath: pathForFile,
        uploadImage,
        uploadFile,
        imageSlots: imageSlotsLeft(attachments),
        imageBytes: imageBytesLeft(attachments),
      });
      if (added.length) addAttachments(added);
      if (notice) setAttachmentNotice(notice);
    } finally {
      changeDraftAttachmentPending(draftId, false);
    }
    refocusInput();
  };

  const pickers = useComposerFilePickers((files) => void pickFiles(files));
  useOfferedComposerFiles(draftId, (files) => void pickFiles(files));
  const hasContent = Boolean(effectiveText.trim()) || attachments.length > 0;
  const { sendHeld, holdSend } = useSendHold(busy, singleRow, `${threadId}|${bot?.id}`);
  const held = Boolean(sendHeld) && !hasContent && !locked;
  const filled = hasContent || held;
  const callTarget = bot?.id;
  const calling = callTarget !== undefined && onCall === callTarget;
  // a Stop pressed here takes the button away at once: the turn reads as over before the server says so
  const stopPressed = Boolean(useStopPress(threadId || undefined));
  const stoppable = (busy || Boolean(bot?.waitingForTeammates && !bot.waitingOnStarted)) && !stopPressed;
  const live = voiceCallsEnabled();
  // the composer never shows Stop (the owner's rule): only send and voice, even while the bot works
  const stopInSlot = false;
  const callShown = !filled && !dictating;
  const stopShown = stoppable && !locked && callShown && composerStopEnabled(state.config);
  // the round button's glyph pops in only when it swaps here (call, send, stop); a fresh composer, as on a chat
  // switch, shows it at rest like grok's
  const glyphShape = `${filled}|${held}|${stopInSlot}|${callShown}`;
  const slotColor = bot?.color;
  const slot = useMemo(() => slotColors(slotColor), [slotColor]);
  // A one-to-one bot at work: Enter does the chosen follow-up and Ctrl/⌘ with it the other one.
  const followUpFor = (alternate: boolean) => sentFollowUp({ running: busy && Boolean(bot), alternate, preferred: followUpDefault }) ?? undefined;
  const steersNow = followUpFor(false) === "steer";
  const sendNames = sendLabels({ busy, canSteer: steersNow, name: busyName, sendLabel }); const followUpHintId = useId(), followUpHinted = busy && Boolean(bot) && !singleRow && !phoneApp() && filled && !locked && !dictating && !held;
  // grok's round button keeps one glyph stack and crossfades it; ours swaps the button, so the glyph it showed fades
  // out over the new one's
  const slotGlyph: SlotGlyph | null = !simpleDock || calling || locked ? null
    : held ? "arrow-up"
    : hasContent ? (busy && !steersNow ? null : "arrow-up")
    : stopInSlot ? "stop"
    : callShown && live && bot ? "waveform" : null;
  const [glyphs, setGlyphs] = useState({ shape: glyphShape, swapped: false, glyph: slotGlyph, from: null as SlotGlyph | null, swaps: 0, held, fromHeld: false });
  if (glyphs.shape !== glyphShape) {
    setGlyphs(slotGlyph === glyphs.glyph
      ? { ...glyphs, shape: glyphShape, held }
      : { shape: glyphShape, swapped: true, glyph: slotGlyph, from: glyphs.glyph, swaps: glyphs.swaps + 1, held, fromHeld: glyphs.held });
  }
  const actionsRef = useSlotHandoff(singleRow);
  const ghostGlyph = glyphs.swapped && glyphs.from && slotGlyph && glyphs.from !== slotGlyph ? glyphs.from : null;
  const retryFailedSend = (failed: FailedComposerSend) => {
    const failedMode = failed.channelMode ?? "chat";
    if (failed.requestText.includes("<attached-image ") && !botSupportsImages(bot)) {
      dispatch({ type: "error", message: t("composer.error.noImages"), threadId });
      return;
    }
    forgetFailedComposerSend(draftId, failed.id);
    const retry = {
      sendId: failed.sendId,
      text: failed.requestText,
      replyToId: failed.replyToId,
      threadId: failed.threadId, mentions: failed.mentions, refs: refsForSend(failed.refs),
      onError: () => {
        rememberFailedComposerSend(draftId, {
          sendId: failed.sendId,
          text: failed.text,
          requestText: failed.requestText,
          replyToId: failed.replyToId,
          threadId: failed.threadId, mentions: failed.mentions, refs: failed.refs,
          channelMode: failed.channelMode, attachments: failed.attachments,
        });
      },
    };
    if (bot) {
      dispatch({ type: "send", botId: bot.id, mode: failedMode, ...retry });
    }
  };
  const editFailedSend = (failed: FailedComposerSend) => {
    const next = editFailedComposerSend(draftId, failed); restoreMentionPicks(draftId, failed.mentions); restoreRefPicks(draftId, failed.refs); setCaret(next.length);
    requestAnimationFrame(() => { inputRef.current?.focus(); inputRef.current?.setSelectionRange(next.length, next.length); });
  };
  const keyGate = useKeyGate({ text, clearOnChange: `${threadId}\n${effectiveText}`, messages: bot?.messages, botName: bot?.name ?? "", bots: bot ? [bot.id] : [],
    removeFromDraft: (key) => { const rest = withoutKey(text, key); editText(rest); setCaret(rest.length); }, landPaste: (pasted, start, end) => landPaste(pasted, start, end, true),
    replaceInDraft: (key, ref) => { editText(text.replace(key, ref)); editAttachments((prev) => prev.map((one) => one.kind === "paste" && one.text.includes(key) ? { ...pasteAttachment(one.text.replace(key, ref)), id: one.id } : one)); },
    focus: () => requestAnimationFrame(() => inputRef.current?.focus()) }); const clearField = () => { editText(""); setCaret(0); };
  const send = (followUp: FollowUp | undefined = followUpFor(false)) => {
    if (locked || attachmentPending || unsentUpload) return;
    if (bot && !attachments.length && !replyTo && !quote && ranAsChatCommand({ ask: askConfirm, text, botId: bot.id, threadId, compactable: Boolean(compactableTask), dispatch, clear: clearField })) return;
    if (
      attachments.some((attachment) => attachment.kind === "image") &&
      !botSupportsImages(bot)
    ) {
      dispatch({ type: "error", message: t("composer.error.noImages"), threadId });
      return;
    }
    if (dictating) {
      take.finish();
      setSendAfterVoice({ followUp });
      return;
    }
    if (!attachments.length && !replyTo && !quote && !pointedChips(threadId).length && effectiveChannelMode === "chat" && typedYesAllows()) {
      take.stop(); setText(""); refocusInput();
      return;
    }
    const composed = composeMessage(serializeThreadRefs(effectiveText, threads, currentBotId), attachments);
    if (!composed) return;
    take.stop();
    const body = restoredRequestText(draftId) ?? withSelectionQuote(quote, composed);
    if (keyGate.holds(body, followUp)) return;
    const sentDraft: ComposerDraftSnapshot = {
      draftId,
      revision: draftRevision(draftId),
      sendId: restoredSendId(draftId) ?? randomUuid(),
      text,
      requestText: body,
      attachments: [...attachments],
      reply: replyTo ?? null,
      quote,
      replyToId: replyTo?.id,
      threadId,
      channelMode: effectiveChannelMode, mentions: picks.ids(body), ...(effectiveChannelMode === "goal" ? {} : { refs: refPicks.refs(body) }),
    };
    const sendId = sentDraft.sendId;
    const onSettled = phoneApp() || phoneOffline() ? () => {} : holdSend(sendId); // the phone turns its button with the send
    if (bot) {
      const isGoal = effectiveChannelMode === "goal", points = isGoal ? null : takePointedChips(threadId), inView = isGoal || points ? undefined : canvasInView(threadId);
      const putMarksBack = takeMarkedPictures(attachments.flatMap((one) => attachmentUnsent(one) ? [] : [one.id]));
      noteSendLaunch(sendId);
      dispatch({
        type: "send", botId: bot.id, text: body, sendId: sentDraft.sendId, replyToId: replyTo?.id, threadId, mode: effectiveChannelMode, mentions: sentDraft.mentions, refs: refsForSend(sentDraft.refs),
        ...(points ? { pointed: points.pointed } : {}), ...(inView ? { inView } : {}), ...(followUp ? { followUp } : {}),
        onError: () => { points?.restore(); restoreDraft(sentDraft); putMarksBack(); }, onSettled,
      });
    }
    setText("");
    setAttachments(attachments.filter(attachmentUnsent)); picks.clear(); refPicks.clear(); setAttachmentNotice(null);
    onConsumeReply?.(); setSelectionQuote(draftId, null);
    setChannelMode("chat");
    // a click on the round button takes focus, and the button unmounts once the field is empty; grok hands it back
    if (!window.matchMedia?.("(hover: none) and (pointer: coarse)").matches) refocusInput();
  };
  useLayoutEffect(() => {
    if (!sendAfterVoice || dictating) return;
    setSendAfterVoice(null);
    if (!take.problem) send(sendAfterVoice.followUp);
  });
  useDictationKeys(!locked, shellRef, { takeRunning: dictating, sendKey, toggle: take.toggle, finish: take.finish, cancel: take.cancel, send: () => send(followUpFor(false)) });
  const cancelTake = take.cancel;
  useEffect(() => (phone && hearing ? closesOnBack(cancelTake) : undefined), [phone, hearing, cancelTake]);
  const voiceWasOn = useRef(false);
  useEffect(() => {
    const was = voiceWasOn.current;
    voiceWasOn.current = dictating;
    if (dictating || !was || document.activeElement !== micButtonRef.current || window.matchMedia?.("(hover: none) and (pointer: coarse)").matches) return;
    requestAnimationFrame(() => {
      const input = inputRef.current;
      if (input && !input.disabled && document.activeElement === micButtonRef.current) input.focus({ preventScroll: true });
    });
  }, [dictating]);

  const handlePaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const copiedFiles = Array.from(e.clipboardData.files ?? []);
    if (copiedFiles.some((file) => !isImageFile(file))) {
      // a file copied in Finder, such as the tako-notes.md another AI made
      e.preventDefault();
      void pickFiles(copiedFiles);
      return;
    }
    const imageFiles = clipboardImageFiles(e.clipboardData);
    if (imageFiles.length > 0 || clipboardHasImages(e.clipboardData)) {
      e.preventDefault();
      if (!engineSupportsImages) {
        dispatch({
          type: "error",
          message: t("composer.error.noImages"), threadId,
        });
        return;
      }
      if (!imageFiles.length) {
        dispatch({ type: "error", message: t("composer.error.clipboardImage"), threadId });
        return;
      }
      const notices: string[] = [];
      const kept = imagesThatFit(imageFiles, imageSlotsLeft(attachments), (notice) => notices.push(notice), imageBytesLeft(attachments));
      const asFiles = kept.filter(imageSentAsFile);
      setAttachmentNotice(attachNotice(notices, asFiles.length ? [imagesAsFilesNotice(asFiles.map((file) => file.name))] : []));
      changeDraftAttachmentPending(draftId, true);
      void (async () => {
        try {
          const results = await Promise.allSettled(kept.map((file) => imageSentAsFile(file) ? uploadFile(file) : uploadImage(file)));
          for (const [index, result] of results.entries()) {
            if (result.status === "rejected") {
              dispatch({
                type: "error",
                message: uploadFailure(kept[index]!.name, result.reason), threadId,
              });
            }
          }
        } finally {
          changeDraftAttachmentPending(draftId, false);
        }
      })();
      return;
    }
    const pasted = e.clipboardData.getData("text/plain");
    const start = e.currentTarget.selectionStart ?? text.length, end = e.currentTarget.selectionEnd ?? start;
    if (keyGate.holdsPaste(pasted, start, end) || landPaste(pasted, start, end, false)) e.preventDefault();
  };
  const landPaste = (pasted: string, start: number, end: number, typeIn: boolean): boolean => {
    // notes another AI wrote for Tako come in, wherever they are pasted, instead of being sent
    if (looksLikeNotes(pasted)) {
      takeNotes(pasted, undefined, "paste", bot?.id);
      return true;
    }
    const reference = threadTokenFromPaste(pasted, threads, currentBotId), spacing = threadTokenSpacing(text, start, end);
    const typed = reference ? spacing.lead + reference.token + spacing.trail : typeIn && !isLongPaste(pasted) ? pasted : null;
    if (typed !== null) {
      editText(text.slice(0, start) + typed + text.slice(end));
      const at = start + typed.length;
      setCaret(at);
      requestAnimationFrame(() => { inputRef.current?.focus(); inputRef.current?.setSelectionRange(at, at); });
      return true;
    }
    if (!isLongPaste(pasted)) return false;
    const same = attachedPaste(attachments, pasted);
    if (same) { setAttachmentFlash({ id: same.id, at: Date.now() }); return true; }
    if (start !== end) {
      editText(`${text.slice(0, start)}${text.slice(end)}`);
      setCaret(start);
    }
    const file = pastedTextFile(pasted);
    if (!file) {
      editAttachments((prev) => [...prev, pasteAttachment(pasted)]);
      return true;
    }
    changeDraftAttachmentPending(draftId, true);
    void uploadFile(file)
      .catch((error: unknown) => setAttachmentNotice(attachNotice([uploadFailure(t("composer.pastedText"), error)])))
      .finally(() => changeDraftAttachmentPending(draftId, false));
    return true;
  };

  const toggleGoal = () => {
    markDraftEdited(draftId);
    if (typedGoalText !== null) {
      const nextCaret = Math.max(0, caret - (text.length - typedGoalText.length));
      editText(typedGoalText);
      setCaret(nextCaret);
      setChannelMode("chat");
      requestAnimationFrame(() => {
        inputRef.current?.focus();
        inputRef.current?.setSelectionRange(nextCaret, nextCaret);
      });
      return;
    }
    setChannelMode((current) => current === "goal" ? "chat" : "goal");
  };
  const goal = { on: effectiveChannelMode === "goal", onToggle: toggleGoal };

  const hint = (shortHint: boolean) => composerPlaceholder({
    approval: blocking || Boolean(asks.inChat), attaching: attachmentPending, attached: attachments.length > 0, listening: hearing, transcribing: take.phase === "finishing",
    replying: Boolean(replyTo), busy, goal: channelMode === "goal", botName: bot?.name ?? "", invitation, setupHint: setupRequestPlaceholder(bot, threadId), question: pendingQuestion(bot?.messages), shortHint,
  });
  const longHintFits = useHintFits(inputRef, hint(false));
  return (
    <div className={cn("pointer-events-none relative px-5", simpleDock ? "pb-4" : "pb-3")}>
      {pickers.problem && <PickProblemCard pickers={pickers} />}{attachmentNotice && <AttachNoticeCard notice={attachmentNotice} onDismiss={() => setAttachmentNotice(null)} onPick={pickers.files} />}
      {bot && compactableTask && !locked && <ComposerResendNotice botId={bot.id} task={compactableTask} busy={busy} draft={text} />}
      <div className="group/dock pointer-events-auto relative w-full">
        {keyGate.warning(send)}
        <ComposerFailedSends sends={failedSends} onRetry={retryFailedSend} onEdit={editFailedSend} onDismiss={(failed) => forgetFailedComposerSend(draftId, failed.id)} />
        <ComposerMarksNotSent draftId={draftId} />
        <SlashCommandMenu listRef={commandListRef} motion={commandMotion} holdsRoom={commandsHoldRoom} commands={commandCandidates} highlight={highlight}
          onPick={pickCommand} onHighlight={setHighlight} />
        <MentionMenu listRef={mentionListRef} motion={mentionMotion} holdsRoom={mentionsHoldRoom} choices={candidates} highlight={highlight}
          onPick={pickMention} onHighlight={(index) => { enterGate.moved(); setHighlight(index); }} />
        {approval && <ApprovalDock approval={shownApproval} threadId={threadId} bot={bot} onCancelTurn={interruptTurn} />}
        <PointedChips threadId={threadId} />{bot && <SetupRequestChip bot={bot} threadId={threadId} />}
        <ComposerAttachments
          items={attachments}
          onAdd={addAttachments}
          allowImages={engineSupportsImages}
          onNotice={setAttachmentNotice}
          onNotes={(notes) => takeNotes(notes, undefined, "drop", bot?.id)}
          onPendingChange={(pending) => changeDraftAttachmentPending(draftId, pending)}
          onDraggingChange={setDragOver}
          uploadImage={uploadImage}
          uploadFile={uploadFile}
        />
        <NotesWaitingLine botId={bot?.id} />
        <QueuedComposerMessages
          items={queuedMessages}
          onSteer={canSteerQueued ? steerQueued : undefined}
          steerInterrupts={!canSteer}
          steering={steering}
          onCancel={(queueId) => {
            if (bot) dispatch({ type: "cancelQueued", botId: bot.id, threadId, queueId });
          }}
          onEdit={locked ? undefined : editQueued}
        />
        <StartedWorkCard threadId={threadId} botId={bot?.id} joined={simpleDock} />
        <div className="relative">
          {/* Plain canvas behind the composer and the strip below it, from the composer's top edge, so the transcript
              ends at the composer with no fade. */}
          <div
            aria-hidden
            data-composer-backdrop
            className={cn("pointer-events-none absolute -left-5 -right-5 top-0 bg-app", simpleDock ? "-bottom-4" : "-bottom-3")}
          />
        <div ref={shellRef} data-tour="composer" data-multiline={multiline ? "" : undefined} data-drag-over={simpleDock && dragOver ? "" : undefined}
          style={pillHeight === undefined ? undefined : { height: pillHeight }} className={cn("@container/composer relative z-[1]", singleRow ? "flex items-end gap-2" : simpleDock ? cn(SIMPLE_COMPOSER, multiline ? "rounded-[18px]" : "rounded-[22px]", joinedPanel && "rounded-t-none") : cn("rounded-2xl px-2 py-1.5", ELEVATED_FLOAT))}>
        {simpleDock && !locked && <ComposerResizeEdge shellRef={shellRef} inputRef={inputRef} onResizing={setResizing} />}
        <div ref={pillContentRef} className={singleRow ? cn("flex min-h-[48px] min-w-0 flex-1 flex-col justify-center rounded-[24px] p-2", ELEVATED_FLOAT) : simpleDock ? "flex shrink-0 flex-col" : "contents"}>
        {replyTo && <ComposerReplyStrip message={replyTo} fallbackName={bot?.name} onClear={onClearReply} />}
        {quote && <ComposerSelectionQuote quote={quote} onClear={clearQuote} />}<SelectionAskPill enabled={!singleRow && !locked} onAsk={askAboutSelection} /><ComposerAttachmentStrip items={attachments} onRemove={removeAttachment} onRetry={retryUpload} onDisplayInChatBox={displayPasteInChatBox} onNotice={setAttachmentNotice} flash={attachmentFlash} />
        {take.problem && <BoxTroubleLine problem={take.problem} onLeave={take.dismissProblem} onRetry={phone ? take.toggle : undefined} onThisDevice={thisDevice ? take.startOnThisDevice : undefined} />}
        <div data-composer-row data-glyph-swap={glyphs.swapped ? "" : undefined} data-glyph-from-held={glyphs.swapped && glyphs.fromHeld ? "" : undefined} style={simpleDock ? slot.vars : undefined} className={cn("flex items-end", simpleDock ? "gap-2" : "gap-1", stacked && "gap-y-2", !singleRow && !simpleDock && "@max-[30rem]/composer:flex-wrap", stacked && "flex-wrap")}>
          {pickers.inputs}
          {singleRow && !locked && (phone && hearing
            ? <button type="button" data-dictation-cancel="" onClick={take.cancel} aria-label={t("composer.dictation.discard")} className="flex size-8 shrink-0 items-center justify-center rounded-full text-ink"><X size={22} aria-hidden="true" /></button>
            : <PhonePlus onAttach={pickers.files} attachChoices={pickers.choices} />)}
          {!locked && !singleRow && (
            <div className={cn("flex items-center gap-1", simpleDock ? "shrink-0" : "flex-wrap")}>
              {simpleDock && <ComposerPlusMenu onAttach={pickers.files} attachChoices={pickers.choices} onPoint={bot && !bot.sidebarHidden && window.takoDesktop?.point ? () => void window.takoDesktop?.point?.start(bot.id) : undefined} />}
              {/* a mode's chip shows only while it is on, so a choice made in the + menu or the bot panel stays in view */}
              {goal?.on && typedGoalText === null && <GoalToggle {...goal} compact={simpleDock} />}
            </div>
          )}
          <MentionTextarea
          // grok keeps 80px clear at the field's end for its mic and voice buttons, whether or not the mic shows
          wrapperClassName={cn(singleRow ? (stacked ? "order-first basis-full px-2.5" : "px-1.5") : simpleDock ? cn(stacked ? "order-first basis-full" : locked && "me-9") : cn("@max-[30rem]/composer:order-first @max-[30rem]/composer:basis-full", stacked && "order-first basis-full"), take.phase === "listening" && !stacked && (compactableTask && !locked ? "me-12" : "me-[74px]"))}
          unsettledWords={take.loose}
          inputRef={inputRef}
          peers={[...state.bots.filter((member) => member.id !== bot?.id), ...refLabels.map((name) => ({ name }))]}
          dir="auto"
          command={inlineCommand}
          rows={1}
          enterKeyHint={sendKey === "enter" ? "send" : "enter"}
          value={text}
          onChange={(e) => {
            if (bot) cueMascot(bot.id, "watch");
            noteInput(e.target.value, (e.nativeEvent as InputEvent).inputType);
            editText(e.target.value);
            setCaret(e.target.selectionStart ?? e.target.value.length);
            setDismissedAt(null);
            setDismissedSlashAt(null); enterGate.typed(candidates.length > 0);
          }}
          onPaste={handlePaste}
          onCompositionStart={() => setComposing(true)}
          onCompositionEnd={() => setComposing(false)}
          onKeyUp={(e) => setCaret((e.target as HTMLTextAreaElement).selectionStart ?? 0)}
          onClick={(e) => setCaret((e.target as HTMLTextAreaElement).selectionStart ?? 0)}
          onKeyDown={(e) => {
            // An input method's confirming Enter and arrows pick its own candidates, not a mention or command.
            // macOS can report keyCode 229 for arrows with no composition open, so arrows trust compositionstart only.
            const arrow = e.key === "ArrowDown" || e.key === "ArrowUp";
            if (arrow ? composing || e.nativeEvent.isComposing : imeComposing(e.nativeEvent)) return;
            if (commandPickerOpen) {
              if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                e.preventDefault();
                const delta = e.key === "ArrowDown" ? 1 : -1;
                setHighlight((current) =>
                  (current + delta + commandCandidates.length) % commandCandidates.length,
                );
                return;
              }
              if (e.key === "Enter" || e.key === "Tab") {
                e.preventDefault();
                pickCommand(commandCandidates[highlight]);
                return;
              }
              if (e.key === "Escape") {
                e.preventDefault();
                setDismissedSlashAt(slash?.start ?? null);
                return;
              }
            }
            if (mentionPickerOpen) {
              if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                e.preventDefault();
                const delta = e.key === "ArrowDown" ? 1 : -1;
                setHighlight((h) => (h + delta + candidates.length) % candidates.length); enterGate.moved();
                return;
              }
              if (e.key === "Tab" || (e.key === "Enter" && enterGate.takes(candidates[highlight]))) {
                e.preventDefault();
                pickMention(candidates[highlight]);
                return;
              }
              if (e.key === "Escape") {
                e.preventDefault();
                setDismissedAt(mention?.start ?? null);
                return;
              }
            }
            if (onClearReply && escapeCancelsReply(e.nativeEvent, { replying: Boolean(replyTo), recording: dictating })) {
              e.preventDefault();
              onClearReply();
              return;
            }
            if (e.key === "ArrowUp" && !hasContent && onEditLast) {
              e.preventDefault();
              onEditLast();
              return;
            }
            const backspaced = attachmentBackspaced(e.nativeEvent, e.currentTarget, attachments);
            if (backspaced) { e.preventDefault(); removeAttachment(backspaced.id); return; }
            const field = e.currentTarget, markdownKey = markdownKeyOf(e.nativeEvent, sendsMessage(e.nativeEvent, sendKey));
            const markdown = markdownKey && markdownKeyEdit(field.value, field.selectionStart, field.selectionEnd, markdownKey);
            if (markdown) { e.preventDefault(); applyTextEdit(field, markdown); setCaret(markdown.caret); return; }
            if (sendsMessage(e.nativeEvent, sendKey)) {
              e.preventDefault();
              send(followUpFor(alternateSend(e.nativeEvent, sendKey)));
            }
          }}
          // Not disabled during an upload: a disabled element drops keyboard focus for good. send() refuses while one
          // is pending.
          disabled={locked}
          style={fieldHeightStyle(fieldHeight)}
          aria-busy={bot?.awaitingThreadSnapshot || undefined}
          placeholder={hint(phoneApp() || !longHintFits)}
          aria-describedby={followUpHinted ? followUpHintId : undefined} aria-label={invitation ?? t("composer.placeholder.bot", { name: bot?.name ?? "" })}
            className={cn(
              // the hint stays on one line and trails off: a long name must not make the empty bar taller than the
              // typed one, or the bar grows each time the field empties
              "block max-h-[9rem] w-full resize-none overflow-y-auto bg-transparent focus:outline-none placeholder:overflow-hidden placeholder:text-ellipsis placeholder:whitespace-nowrap",
              !simpleDock && "px-1 text-[15px] placeholder:text-ink-tertiary",
              simpleDock
                ? cn("text-[14px] leading-5 tracking-[0.01em] placeholder:text-ink/40", stacked ? "min-h-6 px-1 pt-1 pb-0" : "min-h-5 p-0 mt-[3px] mb-px")
                : "min-h-6 py-1 leading-6",
            )}
          />
          <div ref={actionsRef} data-composer-actions className={cn("flex items-center", simpleDock ? "relative gap-2" : cn("gap-1", singleRow && "relative"), !singleRow && !simpleDock && "@max-[30rem]/composer:ml-auto", stacked && "ml-auto")}>{followUpHinted && <FollowUpKeyHint id={followUpHintId} enter={steersNow ? "steer" : "queue"} sendKey={sendKey} />}{!locked && compactableTask && !(phone && effectiveText) && <ComposerContextRing key={compactableTask.threadId} threadId={compactableTask.threadId} usage={compactableTask.usage} hiddenUnderDictation={take.phase === "listening"} />}
        {!locked && <BoxMic phase={take.phase} startedAt={take.startedAt} levels={take.levels} onCall={onCall !== null} narrowLayout={singleRow} buttonRef={micButtonRef} onPress={take.toggle} />}
        {callShown && (live && bot ? (stopShown
          ? <ComposerStopButton onStop={interruptTurn} accent fill={slot.fill} ink={slot.ink} plain={singleRow} compact={!singleRow} />
          : <BoxCallButton bot={bot} fill={slot.fill} ink={slot.ink} plain={singleRow} onCall={calling} />)
          : (stopShown ? <ComposerStopButton onStop={interruptTurn} accent fill={slot.fill} ink={slot.ink} plain={singleRow} compact={!singleRow} /> : <span aria-hidden="true" data-round-spacer="" className={singleRow ? "size-8 shrink-0" : "size-7 shrink-0"} />))}
        {(filled || dictating) && !locked && (
          <ComposerSendButton compact={simpleDock} waits={!held && busy && !steersNow && !phoneApp()} label={sendNames.label} title={sendNames.title} look={slot.button}
            disabled={(held && !singleRow) || attachmentPending || unsentUpload || !filled} onSend={(alternate) => { if (!held) send(followUpFor(alternate)); }} onChoose={send} holdAlternate={busy && Boolean(bot) && (singleRow || phoneApp())}
            menu={undefined} />
          )}
          {ghostGlyph && <SlotGlyphGhost key={glyphs.swaps} glyph={ghostGlyph} ink={slot.ink} />}
          {ghostGlyph === "stop" && !singleRow && (
            <span aria-hidden="true" data-composer-mic-ghost key={`mic-${glyphs.swaps}`} className={cn(SIMPLE_CONTROL, "composer-mic-out pointer-events-none absolute bottom-0 right-9 flex items-center justify-center")}>
              <Icon name="mic" variant="filled" size={16} />
            </span>
          )}
          </div>
        </div>
        </div>
        </div>
        </div>
      </div>
      <div className="pointer-events-auto">
      </div>
    </div>
  );
});
