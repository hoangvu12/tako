import { useEffect, useRef, type CSSProperties, type MouseEvent } from "react";
import { ArrowUp, Clock } from "@/icons";

import type { FollowUpDefault } from "../../../../../../packages/shared/follow-up";
import type { SendKey } from "@/lib/send-key";
import { followUpHintWords } from "./composer-simple";
import { cn } from "@/lib/cn";
import { phoneApp } from "@/lib/store-app";
import { Icon } from "@/components/atoms/icons/Icon";
import { t } from "@/lib/i18n";

export const HOLD_ALTERNATE_MS = 450;

const keepFieldFocusedAndKeyboardUp = (event: MouseEvent) => { if (event.button === 0) event.preventDefault(); };

export function ComposerSendButton({ compact, waits, label, title, look, disabled, onSend, holdAlternate }: {
  compact: boolean;
  waits: boolean;
  label: string;
  title: string;
  look: { className: string; style?: CSSProperties };
  disabled: boolean;
  onSend: (alternate: boolean) => void;
  holdAlternate: boolean;
}) {
  const hold = useRef<{ timer: number; fired: boolean } | null>(null);
  const endHold = () => { if (hold.current) window.clearTimeout(hold.current.timer); };
  useEffect(() => endHold, []);
  return (
    <button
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
      aria-label={label}
      data-composer-send={waits ? "waits" : ""}
      title={title}
      style={waits ? undefined : look.style}
      className={cn(
        "flex shrink-0 items-center justify-center rounded-full disabled:cursor-default",
        compact ? "composer-press size-7" : "size-8",
        waits ? "bg-raised text-ink-secondary hover:bg-raised-hover" : look.className,
      )}
    >
      {waits
        ? <Clock size={compact ? 14 : 15} className={compact ? "composer-glyph" : undefined} />
        : compact ? <Icon name="arrow-up" variant="filled" size={16} className="composer-glyph" /> : <ArrowUp size={16} strokeWidth={1.75} absoluteStrokeWidth />}
    </button>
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

export function ComposerStopButton({ onStop, fill, ink, plain }: { onStop: () => void; fill: string; ink: string; plain: boolean }) {
  return (
    <button type="button" onClick={onStop} data-composer-stop="" aria-label={t("chat.stop")} title={t("chat.stopTurn")}
      style={plain ? undefined : { backgroundColor: fill, color: ink }}
      className={cn("flex shrink-0 items-center justify-center rounded-full",
        plain ? "size-8 text-ink-tertiary hover:text-ink" : "composer-press size-7 hover:brightness-[0.88]")}>
      <span aria-hidden="true" className="composer-glyph block size-[10px] rounded-[2.5px] bg-current" />
    </button>
  );
}
