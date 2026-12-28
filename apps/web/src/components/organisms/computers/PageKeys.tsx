// Adapted from pingdotgg/t3code@00cdceb1 apps/web/src/browser/ServerBrowserSurface.tsx, MIT License, Copyright (c)
// 2026 T3 Tools Inc. (full text in third_party/t3-code/LICENSE); modified.
import { useImperativeHandle, useRef, type FormEvent, type KeyboardEvent, type Ref } from "react";
import { previewStreamModifiers, type PreviewStreamControl, type PreviewStreamInput } from "@/lib/browser-stream-client";
import { t } from "@/lib/i18n";
import { operable } from "./page-points";

// Android reports Backspace only as a deletion of text, not as a key, so the field always holds one invisible character.
const INPUT_SENTINEL = "\u200b";
const BACKSPACE = { key: "Backspace", code: "Backspace", keyCode: 8 } as const;
const DELETE = { key: "Delete", code: "Delete", keyCode: 46 } as const;
const withoutSentinel = (text: string) => text.replace(/^\u200b/, "");

const PLAIN_KEY = /^(?:Key([A-Z])|Digit([0-9]))$/;
function isAltGraph(event: Pick<KeyboardEvent, "key" | "code" | "ctrlKey" | "altKey" | "metaKey">): boolean {
  if (!event.ctrlKey || !event.altKey || event.metaKey || [...event.key].length !== 1) return false;
  const plain = PLAIN_KEY.exec(event.code);
  return !plain || (plain[1] ?? plain[2])!.toLowerCase() !== event.key.toLowerCase();
}

export interface PageKeysHandle {
  readonly focus: () => void;
  readonly letGo: () => void;
}

export function PageKeys({ control, label, send, ref }: {
  control: PreviewStreamControl | null;
  label?: string;
  send: (message: PreviewStreamInput) => void;
  ref: Ref<PageKeysHandle>;
}) {
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const keySentRef = useRef(false);

  useImperativeHandle(ref, () => ({
    focus: () => inputRef.current?.focus({ preventScroll: true }),
    letGo: () => inputRef.current?.blur(),
  }), []);

  const resetInput = (textarea: HTMLTextAreaElement) => {
    keySentRef.current = false;
    textarea.value = INPUT_SENTINEL;
    textarea.setSelectionRange(INPUT_SENTINEL.length, INPUT_SENTINEL.length);
  };

  const sendKeyPress = (key: typeof BACKSPACE | typeof DELETE) => {
    send({ type: "key", action: "down", ...key, modifiers: 0 });
    send({ type: "key", action: "up", ...key, modifiers: 0 });
  };

  const handleKey = (action: "down" | "up", event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (!operable(control)) return;
    keySentRef.current = false;
    if (event.nativeEvent.isComposing || event.keyCode === 229 || event.key === "Process" || event.key === "Unidentified") return;
    if (event.key === "Escape" && event.shiftKey) {
      event.preventDefault();
      event.stopPropagation();
      if (action === "down") event.currentTarget.blur();
      return;
    }
    const altGraph = isAltGraph(event);
    const shortcut = (event.ctrlKey || event.metaKey) && !altGraph;
    if (shortcut && event.key.toLowerCase() === "v") return;
    if (event.shiftKey && event.key === "Insert") return;
    const text = shortcut ? undefined : [...event.key].length === 1 ? event.key : event.key === "Enter" ? "\r" : undefined;
    const modifiers = altGraph ? previewStreamModifiers({ altKey: false, ctrlKey: false, metaKey: false, shiftKey: event.shiftKey }) : previewStreamModifiers(event);
    send({ type: "key", action, key: event.key, code: event.code, keyCode: event.keyCode, ...(action === "down" && text !== undefined ? { text } : {}), modifiers });
    // Some Android keyboards edit the textarea even when keydown is prevented.
    keySentRef.current = action === "down" && !shortcut && (text !== undefined || event.key === "Backspace" || event.key === "Delete");
    if (shortcut) return;
    event.preventDefault();
    event.stopPropagation();
  };

  const handleInput = (event: FormEvent<HTMLTextAreaElement>) => {
    const native = event.nativeEvent;
    if (native instanceof InputEvent && native.isComposing) return;
    const textarea = event.currentTarget;
    const inputType = native instanceof InputEvent ? native.inputType : "";
    if (keySentRef.current) keySentRef.current = false;
    else if (inputType === "deleteContentBackward") sendKeyPress(BACKSPACE);
    else if (inputType === "deleteContentForward") sendKeyPress(DELETE);
    else {
      const text = withoutSentinel(textarea.value);
      if (text) send({ type: "text", text });
    }
    resetInput(textarea);
  };

  return (
    // iOS zooms the page when a focused field is smaller than 16px.
    <textarea
      ref={inputRef}
      aria-label={label ?? t("browser.stream.page")}
      aria-description={t("browser.stream.keysHint")}
      aria-keyshortcuts="Shift+Escape"
      autoCapitalize="off"
      autoComplete="off"
      autoCorrect="off"
      spellCheck={false}
      disabled={!operable(control)}
      defaultValue={INPUT_SENTINEL}
      onFocus={(event) => resetInput(event.currentTarget)}
      className="sr-only left-0 top-0 text-base"
      onKeyDown={(event) => handleKey("down", event)}
      onKeyUp={(event) => handleKey("up", event)}
      onInput={handleInput}
      onCompositionEnd={(event) => {
        const text = withoutSentinel(event.data);
        if (text) send({ type: "text", text });
        resetInput(event.currentTarget);
      }}
      onCopy={(event) => event.preventDefault()}
      onCut={(event) => event.preventDefault()}
      onPaste={(event) => {
        event.preventDefault();
        const text = event.clipboardData.getData("text/plain");
        if (text) send({ type: "text", text });
      }}
    />
  );
}
