import { DEFAULT_FOLLOW_UP, type FollowUpDefault } from "../../../../packages/shared/follow-up";
import { isMacPlatform } from "./keyboard-shortcuts";
import type { SendKey } from "./send-key";
import { savedChoice } from "./saved-choice";

export const FOLLOW_UP_KEY = "tako-follow-up-v2";

export function parseFollowUpDefault(value: string | null | undefined): FollowUpDefault {
  return value === "queue" || value === "steer" ? value : DEFAULT_FOLLOW_UP;
}

export function alternateSend(event: Pick<KeyboardEvent, "ctrlKey" | "metaKey" | "shiftKey">, mode: SendKey): boolean {
  const mod = event.ctrlKey || event.metaKey;
  return mode === "mod-enter" ? mod && event.shiftKey : mod;
}

export function alternateSendLabel(mode: SendKey, mac: boolean = isMacPlatform()): string {
  const mod = mac ? "⌘" : "Ctrl";
  return mode === "mod-enter" ? `${mod}+Shift+Enter` : `${mod}+Enter`;
}

export function followUpKeyGlyphs(mode: SendKey, mac: boolean = isMacPlatform()): { send: string; alternate: string } {
  const mod = mac ? "⌘" : "Ctrl ";
  const shift = mac ? "⇧" : "Shift ";
  return mode === "mod-enter" ? { send: `${mod}↵`, alternate: `${mod}${shift}↵` } : { send: "↵", alternate: `${mod}↵` };
}

const followUp = savedChoice(FOLLOW_UP_KEY, parseFollowUpDefault, (choice) => choice);

export const setFollowUpDefault = followUp.save;
export const useFollowUpDefault = (): FollowUpDefault => followUp.useChoice(() => DEFAULT_FOLLOW_UP);
