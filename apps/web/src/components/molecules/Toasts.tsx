import { useContext, useEffect, useEffectEvent, useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { createToaster, Toast as ToastFrame, ToastAction, ToastClose, ToastRegion, ToastTitle } from "@ui-sdk/react/toast";
import { Button } from "@/components/atoms/Button";
import { IconButton } from "@/components/atoms/IconButton";
import { Icon } from "@/components/atoms/icons/Icon";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { isGlassDark, safeInsetPx, useGlassPill } from "@/mobile/glass/overlays";
import { PlatformContext } from "@/mobile/platform";
import { popupHome } from "./popup";

const PLAIN_MS = 5_000;
const WITH_ACTION_MS = 12_000;
const DELETE_UNDO_MS = 8_000;

export type ToastTone = "done" | "error";
interface ToastAsk {
  kind?: string;
  tone?: ToastTone;
  action?: { label: string; onPress: () => unknown };
  ms?: number;
  onGone?: () => void;
}

const toaster = createToaster<string>();

const versionOf = (kind: string) => toaster.toasts().find((toast) => toast.id === kind)?.version;

const pressing = (kind: string, { action, onGone }: ToastAsk) => async () => {
  const pressed = versionOf(kind);
  await action?.onPress();
  if (versionOf(kind) !== pressed) return;
  toaster.dismiss(kind);
  onGone?.();
};

const shape = (kind: string, ask: ToastAsk) => {
  const { tone = "done", action, ms, onGone } = ask;
  return {
    type: tone === "error" ? "error" as const : "success" as const,
    duration: ms ?? (action ? WITH_ACTION_MS : PLAIN_MS),
    action: action && { label: action.label, dismiss: false, onAction: pressing(kind, ask) },
    onDismiss: ({ reason }: { reason: string }) => { if (reason !== "imperative") onGone?.(); },
  };
};

let unnamed = 0;

export function say(text: string, ask: ToastAsk = {}): void {
  const id = ask.kind ?? `message-${++unnamed}`;
  toaster(text, { ...shape(id, ask), id });
}

export function sayWithUndo({ kind, text, failedText, undo }: { kind: string; text: string; failedText: string; undo: () => Promise<unknown> }): void {
  const sayItFailed = () => say(failedText, { kind, tone: "error", ms: DELETE_UNDO_MS });
  say(text, { kind, ms: DELETE_UNDO_MS, action: { label: t("common.undo"), onPress: () => undo().catch(sayItFailed) } });
}

export const takeToastBack = (kind: string): void => toaster.dismiss(kind);

export function Toast({ kind, text, tone, action, onGone }: { kind: string; text: string; tone?: ToastTone; action?: { label: string; onPress: () => void }; onGone: () => void }) {
  const press = useEffectEvent(() => action?.onPress());
  const gone = useEffectEvent(onGone);
  const label = action?.label;
  useEffect(() => {
    say(text, { kind, tone, action: label === undefined ? undefined : { label, onPress: () => press() }, onGone: () => gone() });
  }, [kind, text, tone, label]);
  useEffect(() => () => takeToastBack(kind), [kind]);
  return null;
}

const countShown = () => toaster.toasts().length;

function useChatColumn(): { center: number; width: number } | null {
  const shown = useSyncExternalStore(toaster.subscribe, countShown, countShown);
  const [column, setColumn] = useState<{ center: number; width: number } | null>(null);
  useLayoutEffect(() => {
    if (!shown) return;
    const place = () => {
      const main = document.querySelector("main")?.getBoundingClientRect();
      setColumn(main && main.width > 0 && main.width < window.innerWidth - 1 ? { center: Math.round(main.left + main.width / 2), width: Math.round(main.width) } : null);
    };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [shown]);
  return column;
}

function pillClearance(): number {
  const composer = document.querySelector(".mobile-sheet-layer") ? null : document.querySelector<HTMLElement>('.tako-mobile [data-tour="composer"]')?.getBoundingClientRect();
  return composer && composer.height > 0 && composer.top < window.innerHeight
    ? Math.max(28, Math.round(window.innerHeight - composer.top + 12))
    : Math.round(safeInsetPx("bottom") + 28);
}

function ToastFace({ kind, text, error, actionLabel }: { kind: string; text: string; error: boolean; actionLabel?: string }) {
  const glass = useContext(PlatformContext)?.glass;
  const pillId = useId();
  const action = useRef<HTMLButtonElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  const [offset] = useState(pillClearance);
  const drawnByThePhone = useGlassPill(glass, "bottom", {
    id: `toast:${pillId}`, text, tone: error ? "error" : "success", symbol: error ? "exclamationmark.circle.fill" : "checkmark",
    offset, dark: isGlassDark(), actionLabel, dismissible: true,
  }, { onAction: () => action.current?.click(), onDismiss: () => close.current?.click() });
  return (
    <ToastFrame data-toast={kind} className={cn("ui-toast", drawnByThePhone && "pointer-events-none opacity-0")}>
      <span aria-hidden="true" className={cn("inline-flex shrink-0", error ? "text-danger" : "text-ink-secondary")}>
        <Icon name={error ? "exclamation-circle" : "check"} size={13} />
      </span>
      <ToastTitle className="min-w-0 flex-1 break-words" />
      <ToastAction ref={action} render={({ children, ...button }, { pending }) => <Button {...button} size="row" busy={pending}>{children}</Button>} />
      <ToastClose ref={close} aria-label={t("chat.error.dismiss")} render={({ children, ...button }) => <IconButton {...button} label={t("chat.error.dismiss")} size="tight">{children}</IconButton>}>
        <Icon name="close" size={12} />
      </ToastClose>
    </ToastFrame>
  );
}

export function Toasts() {
  const column = useChatColumn();
  return (
    <ToastRegion
      toaster={toaster}
      container={popupHome()}
      align="center"
      maxVisible={1}
      shortcut={null}
      pauseOnWindowBlur={false}
      pendingAnnouncement=""
      aria-label={t("notifications.title")}
      className="tako-toasts"
      style={column ? { insetInlineStart: column.center, width: `min(440px, ${column.width - 32}px)` } : undefined}
    >
      {(toast) => <ToastFace kind={toast.id} text={String(toast.title)} error={toast.type === "error"} actionLabel={toast.action && String(toast.action.label)} />}
    </ToastRegion>
  );
}
