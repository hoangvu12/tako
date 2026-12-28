import { useEffect, useRef, type MouseEvent } from "react";
import { Clock } from "@/icons";

import type { FollowUpDefault } from "../../../../../../packages/shared/follow-up";
import type { SendKey } from "@/lib/send-key";
import { followUpHintWords } from "./composer-simple";
import { phoneApp } from "@/lib/store-app";
import { IconButton } from "@/components/atoms/IconButton";
import { Icon } from "@/components/atoms/icons/Icon";
import { t } from "@/lib/i18n";

export const HOLD_ALTERNATE_MS = 450;

const keepFieldFocusedAndKeyboardUp = (event: MouseEvent) => { if (event.button === 0) event.preventDefault(); };

export function ComposerSendButton({ isPhoneLayout, waits, label, title, disabled, onSend, holdAlternate }: {
  isPhoneLayout: boolean;
  waits: boolean;
  label: string;
  title: string;
  disabled: boolean;
  onSend: (alternate: boolean) => void;
  holdAlternate: boolean;
}) {
  const hold = useRef<{ timer: number; fired: boolean } | null>(null);
  const endHold = () => { if (hold.current) window.clearTimeout(hold.current.timer); };
  useEffect(() => endHold, []);
  return (
    <IconButton
      look={waits ? "filled" : "bot"}
      size={isPhoneLayout ? "window" : "row"}
      onClick={(event) => {
        if (hold.current?.fired) { hold.current = null; return; }
        onSend(event.metaKey || event.ctrlKey);
      }}
      onPointerDown={holdAlternate ? (event) => {
        endHold();
        hold.current = null;
        if (event.pointerType === "mouse" || disabled) return;
        const press = { timer: 0, fired: false };
        press.timer = window.setTimeout(() => { press.fired = true; onSend(true); }, HOLD_ALTERNATE_MS);
        hold.current = press;
      } : undefined}
      onMouseDown={phoneApp() ? keepFieldFocusedAndKeyboardUp : undefined}
      onPointerUp={holdAlternate ? endHold : undefined}
      onPointerCancel={holdAlternate ? () => { endHold(); hold.current = null; } : undefined}
      onContextMenu={holdAlternate ? (event) => event.preventDefault() : undefined}
      disabled={disabled}
      label={label}
      title={title}
      data-composer-send={waits ? "waits" : ""}
    >
      {waits ? <Clock size={isPhoneLayout ? 15 : 14} className="composer-glyph" /> : <Icon name="arrow-up" variant="filled" size={16} className="composer-glyph" />}
    </IconButton>
  );
}

export function FollowUpKeyHint({ id, enter, sendKey }: { id: string; enter: FollowUpDefault; sendKey: SendKey }) {
  const hint = followUpHintWords(enter, sendKey);
  return (
    <span data-composer-follow-up-hint="" className="pointer-events-none relative top-px me-0.5 shrink-0 whitespace-nowrap text-small text-ink/40 @max-[26rem]/composer:hidden">
      <span aria-hidden="true">{hint.text}</span>
      <span id={id} className="sr-only">{hint.aria}</span>
    </span>
  );
}

export function ComposerStopButton({ onStop, isPhoneLayout }: { onStop: () => void; isPhoneLayout: boolean }) {
  return (
    <IconButton look={isPhoneLayout ? "quiet" : "bot"} size={isPhoneLayout ? "window" : "row"} onClick={onStop} data-composer-stop="" label={t("chat.stop")} title={t("chat.stopTurn")}>
      <span className="composer-glyph block size-[10px] rounded-[2.5px] bg-current" />
    </IconButton>
  );
}
