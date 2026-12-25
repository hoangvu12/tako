import { activeLocale } from "./i18n";
import { isMacPlatform } from "./keyboard-shortcuts";
import { savedChoice } from "./saved-choice";

export const SEND_KEY_KEY = "tako-send-key";

/** The Enter-adds-a-line modes are for input methods that confirm a conversion with Enter (Japanese). */
export const SEND_KEYS = ["enter", "shift-enter", "mod-enter"] as const;
export type SendKey = (typeof SEND_KEYS)[number];

export function defaultSendKey(locale: string = activeLocale()): SendKey {
  return locale === "ja" || locale.startsWith("ja-") ? "mod-enter" : "enter";
}

export function parseSendKey(value: string | null | undefined, fallback: SendKey = defaultSendKey()): SendKey {
  return SEND_KEYS.find((mode) => mode === value) ?? fallback;
}

/** isComposing, or keyCode 229: WebKit delivers the confirming Enter after compositionend. */
export function imeComposing(event: Pick<KeyboardEvent, "isComposing" | "keyCode">): boolean {
  return event.isComposing || event.keyCode === 229;
}

export function sendsMessage(
  event: Pick<KeyboardEvent, "key" | "shiftKey" | "ctrlKey" | "metaKey" | "isComposing" | "keyCode">,
  mode: SendKey,
): boolean {
  if (event.key !== "Enter" || imeComposing(event)) return false;
  if (event.ctrlKey || event.metaKey) return true;
  return mode === "enter" ? !event.shiftKey : mode === "shift-enter" && event.shiftKey;
}

export function sendKeyLabel(mode: SendKey, mac: boolean = isMacPlatform()): string {
  return mode === "enter" ? "Enter" : mode === "shift-enter" ? "Shift+Enter" : mac ? "⌘+Enter" : "Ctrl+Enter";
}

const sendKey = savedChoice<SendKey>(SEND_KEY_KEY, (saved) => parseSendKey(saved), (mode) => mode);

export const setSendKey = sendKey.save;
export const useSendKey = (): SendKey => sendKey.useChoice(() => defaultSendKey());
