import { useEffect, useLayoutEffect, useRef, useState, type FocusEvent, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";

import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { cssCurve, desktopMotion } from "@/lib/desktop-motion";
import { motionReduced, playGhostExit } from "@/lib/ghost-exit";
import { pacedMs } from "@/lib/motion-speed";
import { feel } from "@/mobile/motion";
import { Icon } from "../Icon";
import { rowButtonCls } from "./GrokDialog";

/** Grok's bot-action toast timing: a plain line passes in 5s, one carrying Undo stays 12s. */
export const TOAST_MS = 5_000;
export const UNDO_TOAST_MS = 12_000;
/** An Undo for something deleted: shorter, and held while the pointer or focus is on it. */
export const DELETE_UNDO_MS = 8_000;

/** The one passing line, as Grok's bot-action toast: a 13px glyph (a check, or a red exclamation for an error), the words,
 * an optional small Undo, and an 18px close. Bottom centre, above the message box, there at once and gone at once. */
export function Toast({ text, tone = "done", action, onDone, timeoutMs, className, ...rest }: {
  text: ReactNode;
  tone?: "done" | "error";
  action?: { label: string; onClick: () => void; disabled?: boolean };
  onDone: () => void;
  timeoutMs?: number;
  className?: string;
  "data-notice-toast"?: string;
}) {
  const error = tone === "error";
  const ms = timeoutMs ?? (action ? UNDO_TOAST_MS : TOAST_MS);
  const done = useRef(onDone);
  done.current = onDone;
  const [held, setHeld] = useState(false);
  const left = useRef(ms);
  // the clock restarts only when the words change, not on every render of a caller's inline onDone
  useEffect(() => { left.current = ms; }, [ms, text]);
  useEffect(() => {
    if (held) return;
    const started = Date.now();
    const timer = window.setTimeout(() => done.current(), left.current);
    return () => {
      window.clearTimeout(timer);
      left.current = Math.max(0, left.current - (Date.now() - started));
    };
  }, [ms, text, held]);
  const node = useRef<HTMLDivElement>(null);
  // on a desktop the toast sits over the chat column, so a sidebar beside it in a narrow window never runs under it
  const [column, setColumn] = useState<{ center: number; width: number } | null>(null);
  useLayoutEffect(() => {
    const place = () => {
      const main = document.querySelector("main")?.getBoundingClientRect();
      setColumn(main && main.width > 0 && main.width < window.innerWidth - 1 ? { center: Math.round(main.left + main.width / 2), width: Math.round(main.width) } : null);
    };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, []);
  useToastLeave(node);
  const release = (event: FocusEvent<HTMLDivElement>) => {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setHeld(false);
  };
  const toast = (
    <div ref={node} {...rest} role={error ? "alert" : "status"} aria-live={error ? "assertive" : "polite"} data-kind={tone} className={cn("ui-toast", className)}
      style={column ? { insetInlineStart: column.center, width: `min(440px, ${column.width - 32}px)` } : undefined}
      onPointerEnter={() => setHeld(true)} onPointerLeave={() => setHeld(false)} onFocus={() => setHeld(true)} onBlur={release}>
      <span aria-hidden="true" className={cn("inline-flex shrink-0", error ? "text-danger" : "text-ink-secondary")}>
        <Icon name={error ? "exclamation-circle" : "check"} size={13} />
      </span>
      <span className="min-w-0 flex-1 break-words">{text}</span>
      {action && <button type="button" disabled={action.disabled} onClick={action.onClick} className={rowButtonCls}>{action.label}</button>}
      <button type="button" aria-label={t("chat.error.dismiss")} onClick={onDone} className="ui-toast-close">
        <Icon name="close" size={12} />
      </button>
    </div>
  );
  return typeof document === "undefined" || !document.body ? toast : createPortal(toast, document.body);
}

/** The toast leaves the way it came, from wherever it is, as it unmounts: on the desktop at a pick with a toast motion,
 * on the phone as its feel has toasts leave. */
function useToastLeave(node: RefObject<HTMLDivElement | null>) {
  const held = useRef<HTMLDivElement | null>(null);
  useLayoutEffect(() => { held.current = node.current; });
  useLayoutEffect(() => () => {
    if (motionReduced()) return;
    const exit = toastExit();
    if (!exit) return;
    playGhostExit(held.current, document.body, (ghost) => [ghost.animate(
      [{ opacity: 1, translate: "0 0", scale: "1" }, { opacity: 0, translate: `0 ${exit.y}`, scale: String(exit.scale) }],
      { duration: exit.ms, easing: cssCurve(null), fill: "forwards" },
    )]);
  }, []);
}

function toastExit(): { ms: number; y: string; scale: number } | null {
  if (document.documentElement.dataset.mobileApp) return { ms: 130, y: `${feel.enter.y}px`, scale: 1 };
  const spec = desktopMotion().toast;
  return spec ? { ms: pacedMs(spec.leaveMs), y: spec.leaveY, scale: spec.leaveScale } : null;
}
