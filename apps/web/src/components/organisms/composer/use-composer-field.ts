import { useEffect, useRef, useState } from "react";
import { composerShouldRefocus, composerTakesFocusOnOpen, replyTargetTakesFocus } from "@/lib/composer-attachments";
import { goalTextFromComposer } from "@/lib/composer-commands";
import { draftText, editDraft } from "@/lib/drafts";
import { createCaret } from "./caret";

export type ComposerField = ReturnType<typeof useComposerField>;

export const wordsOf = (text: string) => goalTextFromComposer(text) ?? text;
export const hasWords = (text: string) => wordsOf(text).trim() !== "";

export const opensKeyboardOnFocus = () => window.matchMedia?.("(hover: none) and (pointer: coarse)").matches ?? false;

export function useComposerField({ draftId, replyToId }: { draftId: string; replyToId: string | null }) {
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const [caret] = useState(createCaret);

  const nextFrame = (then: (input: HTMLTextAreaElement) => void) => requestAnimationFrame(() => {
    const input = inputRef.current;
    if (input && !input.disabled) then(input);
  });
  const focusAt = (input: HTMLTextAreaElement, at: number) => { input.focus(); input.setSelectionRange(at, at); };
  const write = (text: string) => editDraft(draftId, text);

  useEffect(() => {
    if (opensKeyboardOnFocus()) return;
    const frame = nextFrame((input) => { if (composerTakesFocusOnOpen(document.activeElement, input)) focusAt(input, input.value.length); });
    return () => cancelAnimationFrame(frame);
  }, []);
  const lastReply = useRef(replyToId);
  useEffect(() => {
    const previous = lastReply.current;
    lastReply.current = replyToId;
    if (!replyTargetTakesFocus(previous, replyToId) || opensKeyboardOnFocus()) return;
    const frame = nextFrame((input) => { if (composerTakesFocusOnOpen(document.activeElement, input)) focusAt(input, input.value.length); });
    return () => cancelAnimationFrame(frame);
  }, [replyToId]);

  return {
    draftId,
    inputRef,
    caret,
    read: () => draftText(draftId),
    write,
    clear: () => { write(""); caret.move(0); },
    placeCaret: (at: number) => { caret.move(at); nextFrame((input) => focusAt(input, at)); },
    showCaret: (at: number) => { caret.move(at); nextFrame((input) => input.setSelectionRange(at, at)); },
    focusEnd: () => { nextFrame((input) => focusAt(input, input.value.length)); },
    focus: () => { nextFrame((input) => input.focus()); },
    refocusIfFree: () => {
      nextFrame((input) => { if (composerShouldRefocus(document.activeElement, input)) focusAt(input, Math.min(caret.at(), input.value.length)); });
    },
  };
}
