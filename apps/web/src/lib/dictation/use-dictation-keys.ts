import { useEffect, useRef, type RefObject } from "react";

import { chatPane, isKeyForChat } from "../chat-pane";
import { imeComposing } from "../ime-composing";
import { sendsMessage, type SendKey } from "../send-key";
import { voiceShortcut } from "../voice-input/shortcut";

const HOLD_TO_TALK_MS = 500;

interface DictationKeys {
  takeRunning: boolean;
  sendKey: SendKey;
  toggle(): void;
  finish(): void;
  cancel(): void;
  send(): void;
}

export function useDictationKeys(on: boolean, shell: RefObject<HTMLElement | null>, keys: DictationKeys): void {
  const latest = useRef(keys);
  latest.current = keys;
  useEffect(() => {
    if (!on) return;
    let heldSince = 0;
    const letGo = () => {
      const held = heldSince && Date.now() - heldSince >= HOLD_TO_TALK_MS;
      heldSince = 0;
      if (held && latest.current.takeRunning) latest.current.finish();
    };
    const onKey = (event: KeyboardEvent) => {
      const box = shell.current;
      if (event.defaultPrevented || !box || box.getClientRects().length === 0) return;
      const now = latest.current;
      if (voiceShortcut(event)) {
        if (!isKeyForChat(chatPane(box), event.target)) return;
        const active = document.activeElement;
        const typingElsewhere = active instanceof HTMLElement && !box.contains(active) && (active.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName));
        if (typingElsewhere || document.querySelector('[aria-modal="true"]')) return;
        event.preventDefault();
        heldSince = now.takeRunning ? 0 : Date.now();
        now.toggle();
        return;
      }
      if (!now.takeRunning || imeComposing(event)) return;
      if (event.key === "Escape") {
        event.preventDefault();
        now.cancel();
      } else if (sendsMessage(event, now.sendKey)) {
        event.preventDefault();
        now.send();
      }
    };
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.code === "KeyD" || event.key === "Control" || event.key === "Meta") letGo();
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", letGo);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", letGo);
    };
  }, [on, shell]);
}
