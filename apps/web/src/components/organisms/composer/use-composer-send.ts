import { useLayoutEffect, useState } from "react";
import { useAskOnBotDevice } from "@/components/organisms/app-frame/AskConfirm";
import { noteSendLaunch } from "@/components/organisms/chat/bubble-entrance";
import { useThreadRefs } from "@/components/organisms/chat/ThreadRefs";
import { canvasInView } from "@/components/organisms/designs/picks";
import { attachmentUnsent, composeMessage, type Attachment } from "@/lib/composer-attachments";
import { ranAsChatCommand } from "@/lib/composer-chat-commands";
import { goalTextFromComposer } from "@/lib/composer-commands";
import { clearSentDraft, draftRevision, editFailedComposerSend, forgetFailedComposerSend, recoverFailedComposerSend, rememberFailedComposerSend, restoredRequestText, restoredSendId, type ComposerSendSnapshot, type FailedComposerSend } from "@/lib/drafts";
import { t } from "@/lib/i18n";
import { mentionPicksFor, refPicksFor, refsForSend, restoreMentionPicks, restoreRefPicks } from "@/lib/mention-picks";
import { pointedChips, takePointedChips } from "@/lib/pointed-chips";
import { randomUuid } from "@/lib/random-uuid";
import { setSelectionQuote, withSelectionQuote } from "@/lib/selection-quote";
import { phoneApp } from "@/lib/store-app";
import { serializeThreadRefs } from "@/lib/thread-refs";
import { takeMarkedPictures } from "@/lib/unsent-marks";
import { phoneOffline } from "@/mobile/network";
import { needsNoNetwork } from "@/lib/server-machine";
import { useStore, type Bot, type Message } from "@/state/store";
import type { FollowUp } from "../../../../../../packages/shared/follow-up";
import type { useBoxDictation } from "./use-box-dictation";
import { opensKeyboardOnFocus, type ComposerField } from "./use-composer-field";
import type { ComposerFiles } from "./use-composer-files";

interface SentDraft extends ComposerSendSnapshot {
  reply: Message | null;
  quote: string | null;
}

export function useComposerSend({ bot, threadId, field, files, attachments, setAttachments, mode, setMode, replyTo, quote, compactable, takesImages, refuses, take, sentAsYes, holdsForVault, holdUntilTurn, usualFollowUp, onConsumeReply, onRestoreReply }: {
  bot: Bot | undefined;
  threadId: string;
  field: ComposerField;
  files: ComposerFiles;
  attachments: Attachment[];
  setAttachments: (next: Attachment[]) => void;
  mode: "chat" | "goal";
  setMode: (mode: "chat" | "goal") => void;
  replyTo: Message | null;
  quote: string | null;
  compactable: boolean;
  takesImages: boolean;
  refuses: boolean;
  take: ReturnType<typeof useBoxDictation>;
  sentAsYes: () => boolean;
  holdsForVault: (body: string, followUp: FollowUp | undefined) => boolean;
  holdUntilTurn: (sendId: string) => () => void;
  usualFollowUp: FollowUp | undefined;
  onConsumeReply?: () => void;
  onRestoreReply?: (message: Message, threadId: string) => void;
}) {
  const { state: { connected }, dispatch } = useStore();
  const ask = useAskOnBotDevice();
  const { threads, currentBotId } = useThreadRefs();
  const { draftId } = field;
  const [afterDictation, setAfterDictation] = useState<{ followUp: FollowUp | undefined } | null>(null);

  const sayNoImages = () => dispatch({ type: "error", message: t("composer.error.noImages"), threadId });
  const restore = (sent: SentDraft) => {
    if (recoverFailedComposerSend(sent) !== "restored") return;
    restoreMentionPicks(sent.draftId, sent.mentions);
    restoreRefPicks(sent.draftId, sent.refs);
    if (sent.reply) onRestoreReply?.(sent.reply, sent.threadId);
    if (sent.quote) setSelectionQuote(sent.draftId, sent.quote);
  };

  const send = (chosen: FollowUp | undefined) => {
    if (refuses) return;
    const text = field.read(), wordsOnly = !attachments.length && !replyTo && !quote;
    if (bot && wordsOnly && ranAsChatCommand({ ask, text, botId: bot.id, threadId, compactable, dispatch, clear: field.clear })) return;
    if (!takesImages && attachments.some((attachment) => attachment.kind === "image")) return sayNoImages();
    if (take.running) {
      take.finish();
      setAfterDictation({ followUp: chosen });
      return;
    }
    const goal = goalTextFromComposer(text), sentMode = goal === null ? mode : "goal";
    if (wordsOnly && !pointedChips(threadId).length && sentMode === "chat" && sentAsYes()) {
      take.stop();
      clearSentDraft(draftId);
      field.refocusIfFree();
      return;
    }
    const composed = composeMessage(serializeThreadRefs(goal ?? text, threads, currentBotId), attachments);
    if (!composed) return;
    take.stop();
    const body = restoredRequestText(draftId) ?? withSelectionQuote(quote, composed);
    if (holdsForVault(body, chosen)) return;

    const picks = mentionPicksFor(draftId), refPicks = refPicksFor(draftId);
    const sent: SentDraft = {
      draftId, threadId, text, quote,
      revision: draftRevision(draftId),
      sendId: restoredSendId(draftId) ?? randomUuid(),
      requestText: body,
      attachments: [...attachments],
      reply: replyTo,
      replyToId: replyTo?.id,
      channelMode: sentMode,
      mentions: picks.ids(body),
      ...(sentMode === "goal" ? {} : { refs: refPicks.refs(body) }),
    };
    const followUp = chosen ?? usualFollowUp;
    const settled = phoneApp() || (phoneOffline() && !needsNoNetwork(connected)) ? () => {} : holdUntilTurn(sent.sendId);
    if (bot) {
      const points = sentMode === "goal" ? null : takePointedChips(threadId), inView = sentMode === "goal" || points ? undefined : canvasInView(threadId);
      const putMarksBack = takeMarkedPictures(attachments.flatMap((one) => attachmentUnsent(one) ? [] : [one.id]));
      noteSendLaunch(sent.sendId);
      dispatch({
        type: "send", botId: bot.id, text: body, sendId: sent.sendId, replyToId: sent.replyToId, threadId, mode: sentMode, mentions: sent.mentions, refs: refsForSend(sent.refs),
        ...(points ? { pointed: points.pointed } : {}), ...(inView ? { inView } : {}), ...(followUp ? { followUp } : {}),
        onError: () => { points?.restore(); restore(sent); putMarksBack(); }, onSettled: settled,
      });
    }
    clearSentDraft(draftId);
    setAttachments(attachments.filter(attachmentUnsent));
    picks.clear();
    refPicks.clear();
    files.setNotice(null);
    onConsumeReply?.();
    setSelectionQuote(draftId, null);
    setMode("chat");
    if (!opensKeyboardOnFocus()) field.refocusIfFree();
  };

  useLayoutEffect(() => {
    if (!afterDictation || take.running) return;
    setAfterDictation(null);
    if (!take.problem) send(afterDictation.followUp);
  });

  return {
    send,
    retryFailed: ({ id, ...failed }: FailedComposerSend) => {
      if (!takesImages && failed.requestText.includes("<attached-image ")) return sayNoImages();
      forgetFailedComposerSend(draftId, id);
      if (!bot) return;
      dispatch({
        type: "send", botId: bot.id, mode: failed.channelMode ?? "chat", sendId: failed.sendId, text: failed.requestText, replyToId: failed.replyToId,
        threadId: failed.threadId, mentions: failed.mentions, refs: refsForSend(failed.refs),
        onError: () => { rememberFailedComposerSend(draftId, failed); },
      });
    },
    editFailed: (failed: FailedComposerSend) => {
      const text = editFailedComposerSend(draftId, failed);
      restoreMentionPicks(draftId, failed.mentions);
      restoreRefPicks(draftId, failed.refs);
      field.placeCaret(text.length);
    },
  };
}
