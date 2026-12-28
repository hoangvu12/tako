import { createContext, useContext, useId, type ComponentType, type MouseEventHandler, type ReactNode, type Ref } from "react";
import { Check, ChevronRight, Copy, type GlyphIcon } from "@/icons";
import { cn } from "@/lib/cn";
import { useCopyFeedback } from "@/lib/copy-text";
import { t } from "@/lib/i18n";
import { Icon, type IconName } from "@/components/atoms/icons/Icon";
import { IconButton } from "@/components/atoms/IconButton";
import { Pressable } from "@/components/atoms/Pressable";
import { useSpot } from "./settings-spot";

export const rowCls = "list-row flex min-h-(--row-min,30px) items-center gap-x-(--row-gap,8px) gap-y-2 rounded-(--row-radius,8px) bg-(--row-fill,transparent) px-(--row-x,8px) py-(--row-y,6px)";
export const smallRowsCls = "px-[calc(var(--row-x,8px)-8px)] py-[calc((var(--row-x,8px)-8px)/2)]";
export const fieldRowCls = cn(rowCls, "flex-col items-stretch gap-2 [--field-x:10px] px-(--field-row-x,calc(var(--row-x,10px)-10px))");
export const rowTitleCls = "text-(length:--row-title-size,13px)/(--row-title-line,18px) tracking-(--row-tracking,0.015em) [font-weight:var(--row-title-weight,inherit)] wrap-break-word text-ink";
export const rowHintCls = "text-(length:--row-hint-size,13px)/(--row-hint-line,18px) tracking-(--row-tracking,0.015em) text-(--row-quiet,var(--color-ink-secondary))";
const oneLineWhereItIsTight = "text-ellipsis wrap-anywhere [overflow:var(--row-hint-overflow,hidden)] [white-space:var(--row-hint-space,nowrap)]";
export const rowHintLineCls = cn(rowHintCls, oneLineWhereItIsTight);
export const rowValueCls = "min-w-0 max-w-[50%] shrink-0 truncate has-[[role=img]]:overflow-visible text-(length:--row-value-size,13px)/(--row-value-line,18px) tracking-(--row-tracking,0.015em) text-(--row-quiet,var(--color-ink-secondary))";
export const rowArrowCls = "size-(--row-arrow,14px) -me-(--row-arrow-out,2px) shrink-0 text-ink-tertiary [:is([data-panel-value],[data-panel-value]+:empty)+&]:-ms-(--row-arrow-pull,0px)";

const besideItsControl = "max-sm:basis-36 max-sm:has-[+.ms-auto]:max-w-max";
const aboveItsControl = "max-sm:basis-[calc(100%-var(--row-mark,24px)-var(--row-gap,8px))] max-sm:*:data-row-hint:min-h-[calc(2*var(--row-hint-line,18px))]";

export function RowText({ title, hint, tone, titleId, hintId, wholeLine = false }: { title: ReactNode; hint?: ReactNode; tone?: "danger" | "warn" | "quiet"; titleId?: string; hintId?: string; wholeLine?: boolean }) {
  const spot = useSpot(title);
  return (
    <div className={cn("min-w-0 flex-1", wholeLine ? aboveItsControl : besideItsControl)}>
      <div id={titleId} {...spot} data-row-title="" className={cn(rowTitleCls, tone === "danger" && "text-danger", tone === "warn" && "text-warning", tone === "quiet" && "text-ink-secondary")}>{title}</div>
      {hint && <div id={hintId} data-row-hint="" className={rowHintLineCls}>{hint}</div>}
    </div>
  );
}

export const rowEndCls = "ms-auto flex min-w-0 max-w-full items-center justify-end gap-2 text-(length:--row-value-size,13px)/(--row-value-line,18px) text-(--row-quiet,var(--color-ink-secondary)) empty:hidden max-sm:flex-wrap";

export function RowMark({ children }: { children: ReactNode }) {
  return <span className="flex h-6 w-(--row-mark,24px) shrink-0 items-center justify-center" aria-hidden="true">{children}</span>;
}

type RowGlyph = GlyphIcon | IconName;

const rowIconCls = "size-(--row-icon,15px)";

export function RowIcon({ icon: Glyph }: { icon: RowGlyph }) {
  return (
    <span className="flex h-6 w-(--row-mark,24px) shrink-0 items-center justify-center rounded-md text-ink-secondary" aria-hidden="true">
      {typeof Glyph === "string" ? <Icon name={Glyph} size={15} className={rowIconCls} /> : <Glyph size={15} className={rowIconCls} />}
    </span>
  );
}

export function RowValue({ value, id }: { value?: ReactNode; id?: string }) {
  if (value === undefined || value === null || value === "" || value === false) return null;
  return <span id={id} data-panel-value="" className={rowValueCls}>{value}</span>;
}

export const UnderRow = createContext<ComponentType<{ title: string; underMark: boolean }> | null>(null);

export function NavRow({ title, hint, value, icon, leading, onClick, drill = true, external = false, danger = false, disabled, tooltip, ...rest }: {
  title: ReactNode;
  hint?: ReactNode;
  value?: ReactNode;
  icon?: RowGlyph;
  leading?: ReactNode;
  onClick: () => void;
  drill?: boolean;
  external?: boolean;
  danger?: boolean;
  disabled?: boolean;
  tooltip?: string;
  ref?: Ref<HTMLButtonElement>;
  "aria-label"?: string;
  "aria-expanded"?: boolean;
  "data-panel-row"?: string;
  "data-panel-page"?: string;
  "data-settings-open"?: string;
  "data-settings-advanced"?: string;
  "data-sheet-row"?: string;
}) {
  const id = useId();
  const named = value !== undefined && value !== null && value !== "" && value !== false;
  return (
    <Pressable
      look="row"
      aria-labelledby={rest["aria-label"] ? undefined : named ? `${id}-title ${id}-value` : `${id}-title`}
      aria-describedby={hint ? `${id}-hint` : undefined}
      {...rest}
      disabled={disabled}
      title={tooltip}
      onClick={onClick}
      className={rowCls}
    >
      {icon && <RowIcon icon={icon} />}
      {leading && <RowMark>{leading}</RowMark>}
      <RowText title={title} hint={hint} tone={danger ? "danger" : undefined} titleId={`${id}-title`} hintId={`${id}-hint`} />
      <RowValue value={value} id={`${id}-value`} />
      {external
        ? <Icon name="link-external" size={12} className="shrink-0 text-ink-tertiary" />
        : drill && <ChevronRight size={14} className={cn(rowArrowCls, "rtl:-scale-x-100")} aria-hidden="true" />}
    </Pressable>
  );
}

export function HintOrError({ hint, error, centred = false }: { hint?: ReactNode; error: ReactNode; centred?: boolean }) {
  return (
    <span className={cn("grid *:col-start-1 *:row-start-1", centred && "items-center")}>
      {hint && <span className="invisible">{hint}</span>}
      <span role="alert" className="wrap-anywhere text-danger">{error}</span>
    </span>
  );
}

const underTheWordsWhereItIsNarrow = "@max-[480px]:max-w-full @max-[480px]:basis-full @max-[480px]:*:w-full";

export function ItemRow({ title, hint, error, value, icon, leading, tone, message, wide = false, wholeLine = false, children, ...rest }: {
  title: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  value?: ReactNode;
  icon?: RowGlyph;
  leading?: ReactNode;
  tone?: "danger" | "warn";
  message?: ReactNode;
  wide?: boolean;
  wholeLine?: boolean;
  children?: ReactNode;
  onClick?: MouseEventHandler<HTMLDivElement>;
  "data-panel-row"?: string;
  "data-select-row"?: string;
  "data-routine-row"?: string;
  "data-sheet-row"?: string;
}) {
  const titleId = useId();
  const Under = useContext(UnderRow);
  return (
    <>
      <div role={children ? "group" : undefined} aria-labelledby={children ? titleId : undefined} data-setting-row="" {...rest} className={cn(rowCls, "flex-wrap")}>
        {icon && <RowIcon icon={icon} />}
        {leading && <RowMark>{leading}</RowMark>}
        <RowText title={title} hint={error ? <HintOrError hint={hint} error={error} /> : hint} tone={tone} titleId={titleId} wholeLine={wholeLine} />
        <RowValue value={value} />
        <div className={cn(rowEndCls, "sm:max-w-[60%]", wide && underTheWordsWhereItIsNarrow)}>{children}</div>
        {message && <div className="basis-full text-(length:--row-hint-size,12px)/(--row-hint-line,16px)">{message}</div>}
      </div>
      {Under && typeof title === "string" && <Under title={title} underMark={Boolean(icon ?? leading)} />}
    </>
  );
}

export function OpenRow({ as: Row = "div", title, hint, value, leading, label, tooltip, onOpen, expanded, disabled, children, ...rest }: {
  as?: "div" | "li";
  title: ReactNode;
  hint?: ReactNode;
  value?: ReactNode;
  leading?: ReactNode;
  label?: string;
  tooltip?: string;
  onOpen?: () => void;
  expanded?: boolean;
  disabled?: boolean;
  children?: ReactNode;
  "data-panel-row"?: string;
  "data-login-row"?: string;
  "data-login-detail"?: string;
  "data-saved-secret"?: string;
}) {
  const id = useId();
  const words = (
    <>
      {leading && <RowMark>{leading}</RowMark>}
      <RowText title={title} hint={hint} titleId={`${id}-title`} hintId={`${id}-hint`} />
    </>
  );
  const wordsCls = "flex min-w-0 flex-1 items-center gap-[inherit] text-start";
  return (
    <Row {...rest} className={cn(rowCls, "relative", onOpen && !disabled && "hover:bg-(--row-hover,color-mix(in_srgb,var(--color-ink)_3.5%,transparent))")}>
      {onOpen ? (
        <Pressable title={tooltip} aria-label={label} aria-labelledby={label ? undefined : value ? `${id}-title ${id}-value` : `${id}-title`} aria-describedby={hint ? `${id}-hint` : undefined}
          disabled={disabled} onClick={onOpen} aria-expanded={expanded}
          className={cn(wordsCls, "after:absolute after:inset-0 after:rounded-[inherit]")}>
          {words}
        </Pressable>
      ) : <div title={tooltip} className={wordsCls}>{words}</div>}
      <RowValue value={value} id={`${id}-value`} />
      <div className={cn(rowEndCls, "relative shrink-0")}>{children}</div>
      {onOpen && <ChevronRight size={14} className={cn(rowArrowCls, "rtl:-scale-x-100", expanded && "rotate-90 rtl:rotate-90")} aria-hidden="true" />}
    </Row>
  );
}

export function ColRow({ children, className, ...rest }: { children: ReactNode; className?: string; "data-panel-row"?: string }) {
  return <div {...rest} className={cn(rowCls, "flex-col items-stretch gap-[9px]", className)}>{children}</div>;
}

export function CopyRow({ title, text, copyLabel, multiline = false, ...rest }: { title: ReactNode; text: string; copyLabel?: string; multiline?: boolean; "data-sheet-row"?: string; "data-copy-row"?: string }) {
  const { state, copy } = useCopyFeedback(text);
  const label = state === "failed" ? t("common.copyFailed") : state === "copied" ? t("settings.s2.copied")
    : copyLabel ?? t("settings.s2.copy", { what: text });
  return (
    <div {...rest} data-copy-row={rest["data-copy-row"] ?? ""} className={rowCls}>
      <div className="min-w-0 flex-1">
        <div data-row-title="" className={rowTitleCls}>{title}</div>
        <code data-copy-text="" className={cn("block font-mono text-small text-ink-secondary select-all", multiline ? "overflow-x-auto whitespace-pre" : "truncate")}>{text}</code>
      </div>
      <IconButton label={label} size="row" square onClick={copy} className="-me-[7.5px] touch:-me-1.5">
        {state === "copied" ? <Check size={14} /> : <Copy size={14} />}
      </IconButton>
    </div>
  );
}

export function NoteRow({ children, tone, ...rest }: { children: ReactNode; tone?: "warn" | "danger"; "data-sheet-row"?: string; "data-selectable"?: "" }) {
  return (
    <div {...rest} role={tone ? "alert" : undefined} className={rowCls}>
      <div data-row-note="" className={cn(rowHintCls, "min-w-0 wrap-anywhere", tone === "danger" ? "text-danger" : tone === "warn" && "text-warning")}>{children}</div>
    </div>
  );
}
