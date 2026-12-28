import { useLayoutEffect, type ClipboardEvent, type KeyboardEvent, type RefObject } from "react";
import { cueMascot } from "@/components/atoms/tako/mascot-events";
import { botCommandText } from "@/lib/bot-button";
import { cn } from "@/lib/cn";
import { attachmentBackspaced, type Attachment } from "@/lib/composer-attachments";
import { inlineSlashCommand, type ComposerSlashCommand } from "@/lib/composer-commands";
import { fieldHeightStyle } from "@/lib/composer-dock";
import { applyTextEdit, markdownKeyEdit, markdownKeyOf } from "@/lib/composer-markdown";
import { useDraftPart } from "@/lib/drafts";
import { alternateSend } from "@/lib/follow-up";
import { t } from "@/lib/i18n";
import { refPicksFor } from "@/lib/mention-picks";
import { escapeCancelsReply } from "@/lib/replies";
import { imeComposing } from "@/lib/ime-composing";
import { sendsMessage, type SendKey } from "@/lib/send-key";
import { useStore, type Bot } from "@/state/store";
import { MentionTextarea } from "./MentionTextarea";
import type { SuggestionKeys } from "./SuggestionList";
import type { useBoxDictation } from "./use-box-dictation";
import { hasWords, type ComposerField as Field } from "./use-composer-field";

function commandAtStart(text: string, builtIn: readonly ComposerSlashCommand[], color: Bot["color"]) {
  const found = inlineSlashCommand(text, builtIn.flatMap((command) => command.kind === "command" ? [command.id] : []));
  if (!found) return undefined;
  const hintKey = found.id === "new" || found.id === "clear" ? null : `composer.commandHint.${found.id}` as const;
  return { end: found.end, color: botCommandText(color), hint: found.hint && hintKey ? t(hintKey) : null };
}

export function ComposerField({ field, bot, builtIn, lists, take, sendKey, isPhoneLayout, isOwnRow, isLocked, hasRing, height, hint, label, keyHintId, attachments, isReplying, onTyped, onLaidOut, composing, onPaste, onSend, onRemoveAttachment, onClearReply, onEditLast }: {
  field: Field;
  bot: Bot | undefined;
  builtIn: readonly ComposerSlashCommand[];
  lists: readonly RefObject<SuggestionKeys | null>[];
  take: ReturnType<typeof useBoxDictation>;
  sendKey: SendKey;
  isPhoneLayout: boolean;
  isOwnRow: boolean;
  isLocked: boolean;
  hasRing: boolean;
  height: number | null;
  hint: string;
  label: string;
  keyHintId: string | undefined;
  attachments: readonly Attachment[];
  isReplying: boolean;
  onTyped: (text: string, inputType: string | undefined) => void;
  onLaidOut: () => void;
  composing: RefObject<boolean>;
  onPaste: (event: ClipboardEvent<HTMLTextAreaElement>) => void;
  onSend: (alternate: boolean) => void;
  onRemoveAttachment: (id: string) => void;
  onClearReply?: () => void;
  onEditLast?: () => void;
}) {
  const { state } = useStore();
  const text = useDraftPart(field.draftId, (whole) => whole);
  useLayoutEffect(onLaidOut, [text]);
  const followCaret = (input: HTMLTextAreaElement) => field.caret.move(input.selectionStart);

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    const key = event.nativeEvent, input = event.currentTarget, handled = () => event.preventDefault();
    const isArrow = event.key === "ArrowDown" || event.key === "ArrowUp";
    const isForInputMethod = isArrow ? composing.current || key.isComposing : imeComposing(key);
    if (isForInputMethod || lists.some((list) => list.current?.takesKey(event))) return;
    if (onClearReply && escapeCancelsReply(key, { replying: isReplying, recording: take.running })) {
      handled();
      return onClearReply();
    }
    if (event.key === "ArrowUp" && onEditLast && !hasWords(text) && !attachments.length) {
      handled();
      return onEditLast();
    }
    const backspaced = attachmentBackspaced(key, input, attachments);
    if (backspaced) {
      handled();
      return onRemoveAttachment(backspaced.id);
    }
    const sends = sendsMessage(key, sendKey), markdownKey = markdownKeyOf(key, sends);
    const markdown = markdownKey && markdownKeyEdit(input.value, input.selectionStart, input.selectionEnd, markdownKey);
    if (markdown) {
      handled();
      applyTextEdit(input, markdown);
      field.caret.move(markdown.caret);
    } else if (sends) {
      handled();
      onSend(alternateSend(key, sendKey));
    }
  };

  const listeningRoom = take.phase === "listening" && !isOwnRow && (hasRing ? "me-12" : "me-[74px]");
  return (
    <MentionTextarea
      inputRef={field.inputRef}
      wrapperClassName={cn(isPhoneLayout ? (isOwnRow ? "order-first basis-full px-2.5" : "px-1.5") : isOwnRow ? "order-first basis-full" : isLocked && "me-9", listeningRoom)}
      unsettledWords={take.loose}
      peers={[...state.bots.filter((one) => one.id !== bot?.id), ...refPicksFor(field.draftId).labels().map((name) => ({ name }))]}
      command={commandAtStart(text, builtIn, bot?.color ?? "green")}
      dir="auto"
      rows={1}
      enterKeyHint={sendKey === "enter" ? "send" : "enter"}
      value={text}
      disabled={isLocked}
      aria-busy={isLocked || undefined}
      aria-label={label}
      aria-describedby={hasWords(text) || attachments.length ? keyHintId : undefined}
      placeholder={hint}
      style={fieldHeightStyle(height)}
      className={cn(
        "block max-h-[9rem] w-full resize-none overflow-y-auto bg-transparent focus:outline-none placeholder:overflow-hidden placeholder:text-ellipsis placeholder:whitespace-nowrap",
        isPhoneLayout ? "min-h-6 px-1 py-1 text-lead leading-6 placeholder:text-ink-tertiary"
          : cn("text-body tracking-[0.01em] placeholder:text-ink/40", isOwnRow ? "min-h-6 px-1 pt-1 pb-0" : "min-h-5 p-0 mt-[3px] mb-px"),
      )}
      onWrite={(input, inputType) => {
        if (bot) cueMascot(bot.id, "watch");
        onTyped(input.value, inputType);
        for (const list of lists) list.current?.noteTyped();
        field.write(input.value);
        followCaret(input);
      }}
      onPaste={onPaste}
      onCompositionStart={() => { composing.current = true; }}
      onCompositionEnd={() => { composing.current = false; }}
      onKeyUp={(event) => followCaret(event.currentTarget)}
      onClick={(event) => followCaret(event.currentTarget)}
      onKeyDown={onKeyDown}
    />
  );
}
