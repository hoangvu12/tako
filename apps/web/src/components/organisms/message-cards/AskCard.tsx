import { useState, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import { hasHiddenCharacters } from "../../../../../../packages/shared/hidden-characters";
import { ArrowUp, Check, Clock3, Square, X } from "@/icons";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import type { TakoColor } from "@/lib/mascot";
import type { Bot } from "@/state/store";
import { TextButton } from "@/components/atoms/TextButton";
import { Spinner } from "@/components/atoms/Spinner";
import { Pressable } from "@/components/atoms/Pressable";
import { IconButton } from "@/components/atoms/IconButton";
import { BareTextArea } from "@/components/atoms/BareField";
import { HiddenCharactersNote, RevealedText } from "@/components/molecules/RevealedText";

export type Asker = Pick<Bot, "name" | "color"> & Partial<Pick<Bot, "avatarUrl" | "avatarCrop" | "avatarZoom" | "avatarFocusX" | "avatarFocusY" | "look" | "mascotFaceColor">>;

export function AskCard({
  source,
  media,
  title,
  meta,
  explanation,
  onDismiss,
  dismissLabel,
  ariaLabel,
  children,
  footer,
  quiet = false,
}: {
  source?: { icon: ReactNode; label: ReactNode };
  media?: ReactNode;
  title: ReactNode;
  meta?: ReactNode;
  explanation?: ReactNode;
  onDismiss?: () => void;
  dismissLabel?: string;
  ariaLabel: string;
  children?: ReactNode;
  footer?: ReactNode;
  quiet?: boolean;
}) {
  const dismiss = onDismiss && dismissLabel ? (
    <IconButton size={source ? "tight" : "row"}
      onClick={onDismiss}
      label={dismissLabel} className={source ? "-me-1" : "-me-1.5 -mt-0.5"}>
      <X size={source ? 14 : 16} />
    </IconButton>
  ) : null;
  const frame = cn("w-full max-w-[560px] rounded-[24px] text-start", ASK_CARD_RING, ASK_CARD_LIFT);
  const aside = quiet && typeof explanation === "string" ? explanation : undefined;
  if (source) {
    return (
      <div role="group" aria-label={ariaLabel} data-ask-card="pending" className={cn(frame, media && "overflow-hidden")}>
        <CardTitlebar icon={source.icon} label={source.label} trailing={dismiss} />
        <div className="px-5 py-1">
          <p className="break-words text-[15px] font-semibold leading-[22px] text-ink"><bdi dir="auto">{title}</bdi></p>
          {explanation && <div title={aside} className={cn("break-words", quiet ? "mt-0.5 line-clamp-2 text-[13px] leading-[18px] text-ink-tertiary" : "text-[14px] leading-5 text-ink-secondary")}>{explanation}</div>}
        </div>
        {media && <div className="mt-4">{media}</div>}
        {children ? <div className="p-4">{children}</div> : !footer && <div className="pb-4" />}
        {footer && <div className={cn("flex flex-wrap items-center justify-end gap-2 px-4 pb-4", children ? "pt-0" : "pt-2.5")}>{footer}</div>}
      </div>
    );
  }
  return (
    <div
      role="group"
      aria-label={ariaLabel}
      data-ask-card="pending"
      className={cn(frame, "px-4 pt-3.5", footer ? "pb-3" : "pb-2")}
    >
      <div className="flex min-w-0 items-start gap-2">
        <div className="min-w-0 flex-1 break-words text-[15px] font-semibold leading-[22px] text-ink">
          <bdi dir="auto">{title}</bdi>
        </div>
        {meta && <span className="mt-0.5 shrink-0 text-[12px] tabular-nums text-ink-tertiary">{meta}</span>}
        {dismiss}
      </div>
      {explanation && <div title={aside} className={cn("mt-1", quiet ? "line-clamp-2 text-[13px] leading-[18px] text-ink-tertiary" : "text-[14px] leading-5 text-ink-secondary")}>{explanation}</div>}
      {children && <div className="mt-3">{children}</div>}
      {footer && <div className="mt-3 flex flex-wrap items-center justify-end gap-2">{footer}</div>}
    </div>
  );
}

export function CardTitlebar({ icon, label, trailing }: { icon: ReactNode; label: ReactNode; trailing?: ReactNode }) {
  return (
    <div className="flex min-h-[52px] min-w-0 items-center gap-2 px-4 py-3.5">
      {icon && <CardSourceIcon>{icon}</CardSourceIcon>}
      <span dir="auto" className="min-w-0 truncate text-[13px] font-medium leading-[18px] text-ink">{label}</span>
      {trailing && <span className="ms-auto flex shrink-0 items-center">{trailing}</span>}
    </div>
  );
}

export function CardSourceIcon({ children }: { children: ReactNode }) {
  return (
    <span aria-hidden="true" className="flex size-5 shrink-0 items-center justify-center overflow-hidden rounded-[6px] border border-transparent bg-(--card-fill) text-ink-secondary">
      {children}
    </span>
  );
}

export function CardSettledRow({ icon, label, summary, summaryWraps = false, tone = "done", title, detail, action, below, ariaLabel }: {
  icon: ReactNode;
  label: ReactNode;
  summary: ReactNode;
  summaryWraps?: boolean;
  tone?: AskSettledTone | "failed";
  title?: ReactNode;
  detail?: ReactNode;
  action?: ReactNode;
  below?: ReactNode;
  ariaLabel?: string;
}) {
  const [open, setOpen] = useState(tone === "failed");
  const opens = Boolean(title || detail);
  const row = (
    <>
      <CardSourceIcon>{icon}</CardSourceIcon>
      <span className={cn("flex min-w-0 gap-x-2", summaryWraps && "max-sm:flex-col")}>
        <span className={cn("font-medium text-ink", summaryWraps ? "sm:shrink-0" : "shrink-0")}>{label}</span>
        <span dir="auto" aria-live="polite" data-settled-summary="" className={cn("min-w-0", summaryWraps ? "break-words" : "truncate", tone === "failed" ? "text-danger" : summaryWraps ? "text-ink-secondary" : "text-ink-tertiary")}>{summary}</span>
      </span>
    </>
  );
  const rowClass = "flex min-h-[52px] min-w-0 flex-1 items-center gap-2 px-4 py-3.5 text-start text-[13px] leading-[18px]";
  return (
    <div
      role="group"
      aria-label={ariaLabel}
      data-ask-card="settled"
      data-tone={tone}
      className={cn("w-fit min-w-[min(100%,560px)] max-w-full", ASK_CARD_RING, ASK_CARD_LIFT, open ? "rounded-[24px]" : "rounded-[18px]")}
    >
      <div className="flex min-w-0 items-center">
        {opens ? (
          <Pressable aria-expanded={open} onClick={() => setOpen((value) => !value)} className={cn(rowClass, "rounded-[18px]")}>
            {row}
          </Pressable>
        ) : <div className={rowClass}>{row}</div>}
        {action && <span className="flex shrink-0 items-center pe-2">{action}</span>}
      </div>
      {open && opens && (
        <div className="w-0 min-w-full px-5 pb-4 pt-1">
          {title && <p className="break-words text-[15px] font-semibold leading-[22px] text-ink">{title}</p>}
          {detail && <div className="break-words text-[14px] leading-5 text-ink-secondary">{detail}</div>}
        </div>
      )}
      {below && <div className="w-0 min-w-full px-5 pb-4">{below}</div>}
    </div>
  );
}

export function AskDetail({ text, mono = false, label }: { text: string; mono?: boolean; label?: string }) {
  const [open, setOpen] = useState(() => mono && hasHiddenCharacters(text));
  const long = text.length > 180 || text.split("\n").length > 3;
  return (
    <div className="mt-2">
      <div className="rounded-[12px] border border-transparent bg-(--card-code-fill) px-3 py-2">
        <div
          dir="auto"
          aria-label={label}
          className={cn("whitespace-pre-wrap [overflow-wrap:anywhere]",
            mono ? "font-mono text-[13px] leading-[18px] text-ink" : "text-[13px] leading-5 text-ink-secondary",
            long && !open && "line-clamp-3")}
        >
          {mono ? <RevealedText text={text} /> : text}
        </div>
      </div>
      {mono && <HiddenCharactersNote text={text} />}
      {long && (
        <TextButton aria-expanded={open} onClick={() => setOpen((value) => !value)} className="mt-1">
          {open ? t("question.showLess") : t("ask.detail.more")}
        </TextButton>
      )}
    </div>
  );
}

export type AskChoice = { label: string; description?: string };

export const ASK_CARD_LIFT = "shadow-[0_2px_8px_var(--card-lift)]";
export const ASK_CARD_RING = "bg-(--chat-card) ring-[0.5px] ring-transparent";

export const choiceLetter = (index: number): string | null => index < 26 ? String.fromCharCode(65 + index) : null;

export function ChoiceLetter({ letter, quiet = false, fill }: { letter: string | null; quiet?: boolean; fill?: string }) {
  if (!letter) return null;
  return (
    <kbd aria-hidden="true" data-letter={letter} style={fill ? { backgroundColor: fill } : undefined} className={cn("flex size-6 shrink-0 items-center justify-center rounded-[8px] border border-transparent font-sans text-[12px] font-medium leading-4 before:content-[attr(data-letter)]",
      fill ? "text-white" : quiet ? "bg-ink/[0.04] text-ink-tertiary" : "bg-ink/[0.06] text-ink-secondary")} />
  );
}

export function AskChoices({ choices, label, onPick, sending = null, picked = [], multi = false, disabled = false, quiet = false, tag }: {
  choices: readonly AskChoice[];
  label: string;
  onPick(label: string): void;
  sending?: string | null;
  picked?: readonly string[];
  multi?: boolean;
  disabled?: boolean;
  quiet?: boolean;
  tag?: `data-${string}`;
}) {
  return (
    <div role={multi ? "group" : "radiogroup"} aria-label={label} onKeyDown={moveChoiceFocus} className="-mx-2 flex flex-col gap-px">
      {choices.map((choice, index) => {
        const on = picked.includes(choice.label) || sending === choice.label;
        return (
          <Pressable
            key={choice.label}
            data-ask-choice=""
            {...(tag ? { [tag]: choice.label } : {})}
            role={multi ? "checkbox" : "radio"}
            aria-checked={on}
            busy={sending === choice.label}
            disabled={disabled || (sending !== null && sending !== choice.label)}
            onClick={() => onPick(choice.label)} className={cn(ASK_CHOICE, on && "bg-fill", quiet && !on && "text-ink-secondary")}>
            <ChoiceLetter letter={choiceLetter(index)} quiet={quiet && !on} />
            <span className="min-w-0 flex-1">
              <span dir="auto" className="block break-words [unicode-bidi:plaintext]">{choice.label}</span>
              {choice.description && <span dir="auto" className="mt-0.5 block break-words text-[13px] leading-[18px] text-ink-secondary [unicode-bidi:plaintext]">{choice.description}</span>}
            </span>
            {sending === choice.label
              ? <Spinner size="icon" />
              : on && <Check size={16} strokeWidth={2.4} aria-hidden="true" className="shrink-0 text-ink" />}
          </Pressable>
        );
      })}
    </div>
  );
}

export function AskReply({ label, placeholder, onSend, sending = false, value, onChange, maxLength, multiline = false, letter }: {
  label: string;
  placeholder: string;
  color?: TakoColor;
  onSend(text: string): void;
  sending?: boolean;
  value: string;
  onChange(text: string): void;
  maxLength?: number;
  multiline?: boolean;
  letter?: string | null;
}) {
  const ready = value.trim().length > 0 && !sending;
  const row = letter !== undefined;
  const send = (event?: FormEvent) => {
    event?.preventDefault();
    if (ready) onSend(value.trim());
  };
  return (
    <form onSubmit={send} className={row
      ? "-mx-2 flex min-h-10 items-center gap-2.5 rounded-[16px] p-2 transition-[background-color] duration-[140ms] ease-[cubic-bezier(.16,1,.3,1)] hover:bg-ink/[0.06] focus-within:bg-ink/[0.06]"
      : "flex items-end gap-2 rounded-[12px] bg-ink/[0.04] py-1 pe-1 ps-3 transition-[background-color] duration-150 ease-[ease] hover:bg-ink/[0.06] focus-within:bg-ink/[0.07]"}>
      {row && <ChoiceLetter letter={letter ?? null} />}
      <BareTextArea
        dir="auto"
        rows={1}
        value={value}
        maxLength={maxLength}
        aria-label={label}
        placeholder={placeholder}
        disabled={sending}
        onValueChange={onChange}
        submitsWith="enter"
        onSubmit={() => send()}
        className={cn("w-auto flex-1 text-body", row ? "min-h-5 py-0.5" : "min-h-8 py-1.5 touch:min-h-9", multiline ? "max-h-40" : "max-h-28")}
      />
      {(!row || ready || sending) && (
        <IconButton type="submit" look="primary" size={row ? "tight" : "window"} label={t("chat.send")} disabled={!ready} busy={sending}>
          <ArrowUp size={row ? 14 : 16} strokeWidth={2.4} />
        </IconButton>
      )}
    </form>
  );
}

export function AskError({ children }: { children: ReactNode }) {
  return <p role="alert" className="mt-2 text-[13px] leading-[18px] text-danger">{children}</p>;
}

export type AskSettledTone = "done" | "closed" | "stopped" | "expired";

const SETTLED_ICON: Record<AskSettledTone, ReactNode> = {
  done: <Check size={13} strokeWidth={2.4} className="text-success" />,
  closed: <X size={13} />,
  stopped: <Square size={11} strokeWidth={2.4} />,
  expired: <Clock3 size={13} />,
};

export function AskSettledLine({
  icon,
  tone = "done",
  children,
  action,
  detail,
  ariaLabel,
}: {
  icon?: ReactNode;
  tone?: AskSettledTone;
  children: ReactNode;
  action?: ReactNode;
  detail?: ReactNode;
  ariaLabel?: string;
}) {
  return (
    <div
      role="group"
      aria-label={ariaLabel}
      data-ask-card="settled"
      data-tone={tone}
      className="w-full max-w-[560px] text-start text-[13px] leading-[18px] text-ink-tertiary"
    >
      <div className="flex min-w-0 items-center gap-1.5">
        <span aria-hidden="true" className="flex size-4 shrink-0 items-center justify-center">
          {icon ?? SETTLED_ICON[tone]}
        </span>
        <span dir="auto" aria-live="polite" className="min-w-0 truncate">{children}</span>
        {action}
      </div>
      {detail}
    </div>
  );
}

export function settledAnswer(answer: string, choices: readonly string[]): ReactNode {
  const label = t(choices.includes(answer) ? "ask.settled.chose" : "ask.settled.answered");
  return <><span>{label}</span> <span className="text-ink-secondary">{answer}</span></>;
}

export const ASK_BUTTON_SHAPE =
  "tako-press inline-flex min-h-9 shrink-0 items-center justify-center gap-1.5 rounded-full px-4 py-1.5 text-center text-[14px] font-medium leading-5 [&>svg]:shrink-0 disabled:cursor-not-allowed pointer-coarse:min-h-11";
const ASK_LOOK = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus disabled:opacity-40";

export const ASK_SECONDARY_BUTTON = `${ASK_BUTTON_SHAPE} ${ASK_LOOK} bg-ink/[0.07] text-ink enabled:hover:bg-ink/[0.11] enabled:active:bg-ink/[0.15]`;

export const CARD_BUTTON_MD =
  "tako-press relative inline-flex h-9 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-4 text-body font-medium not-forced-colors:outline-none forced-colors:border touch:h-11";
export const cardPrimary = (size: string = CARD_BUTTON_MD) => `${size} [--focus-tint:var(--color-focus-on-primary)] bg-primary text-primary-ink ready:hover:bg-primary-hover off:bg-fill-pressed off:text-ink-off`;
export const cardSecondary = (size: string = CARD_BUTTON_MD) => `${size} bg-fill text-ink ready:hover:bg-fill-hover ready:active:bg-fill-pressed off:text-ink-off`;
export const cardTertiary = (size: string = CARD_BUTTON_MD) => `${size} text-ink-secondary ready:hover:bg-fill ready:hover:text-ink keyboard:text-ink ready:active:bg-fill-hover off:text-ink-off`;

export const ASK_CHOICE = "tako-press-soft flex min-h-10 w-full items-center gap-2.5 rounded-[16px] border border-transparent p-[7px] pe-3 text-start text-body text-ink ready:hover:bg-fill off:opacity-40 touch:min-h-11";

export function returnFocusToComposer(): void {
  if (typeof requestAnimationFrame !== "function") return;
  requestAnimationFrame(() => document.querySelector<HTMLTextAreaElement>('[data-tour="composer"] textarea')?.focus());
}

export function focusComposerWhenShown(frames = 60): void {
  if (typeof requestAnimationFrame !== "function" || window.matchMedia?.("(hover: none) and (pointer: coarse)").matches) return;
  const attempt = (left: number) => requestAnimationFrame(() => {
    const input = document.querySelector<HTMLTextAreaElement>('[data-tour="composer"] textarea');
    const active = document.activeElement;
    const elsewhere = active && active !== document.body && active !== document.documentElement && (
      /^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName) || (active as HTMLElement).isContentEditable || active.closest("[role=dialog], [role=alertdialog], [aria-modal=true]"));
    const closing = active?.closest("[data-welcome]");
    if (elsewhere && !closing) return;
    if (input && !input.disabled && !closing) { input.focus(); return; }
    if (left > 0) attempt(left - 1);
  });
  attempt(frames);
}

export function moveChoiceFocus(event: KeyboardEvent<HTMLElement>): void {
  const keys = ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"];
  if (!keys.includes(event.key)) return;
  const group = event.currentTarget;
  const items = Array.from(group.querySelectorAll<HTMLElement>("[data-ask-choice]:not([disabled])"));
  if (!items.length) return;
  const current = items.indexOf(document.activeElement as HTMLElement);
  const rtl = getComputedStyle(group).direction === "rtl";
  const forward = event.key === "ArrowDown" || event.key === (rtl ? "ArrowLeft" : "ArrowRight");
  const backward = event.key === "ArrowUp" || event.key === (rtl ? "ArrowRight" : "ArrowLeft");
  let next = current;
  if (event.key === "Home") next = 0;
  else if (event.key === "End") next = items.length - 1;
  else if (forward) next = current < 0 ? 0 : (current + 1) % items.length;
  else if (backward) next = current < 0 ? items.length - 1 : (current - 1 + items.length) % items.length;
  event.preventDefault();
  items[next]?.focus();
}
