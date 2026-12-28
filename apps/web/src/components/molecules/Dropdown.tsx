import { Fragment, useRef, useState, type ReactNode } from "react";
import { Select, SelectContent, SelectEmpty, SelectInput, SelectItem, SelectList, SelectTrigger } from "@ui-sdk/react/select";
import { ClearField } from "@/components/atoms/ClearField";
import { Icon } from "@/components/atoms/icons/Icon";
import { FIELD_IN_A_DRAWER, fieldSize } from "@/components/atoms/field-look";
import { useOpenWhileOn } from "@/components/atoms/off";
import { Spinner } from "@/components/atoms/Spinner";
import { cn } from "@/lib/cn";
import { triggerSystemControl, useSystemControl } from "@/lib/system-control";
import { systemMenu } from "@/lib/system-menu";
import { keepEscapeInside, POPUP_EDGE, useClosesOnBack, usePopupHome } from "./popup";
import { LIST, popupRow } from "./popup-look";

export interface DropdownOption<V extends string = string> {
  value: V;
  label: ReactNode;
  disabled?: boolean;
  title?: string;
  preview?: ReactNode;
  note?: string;
  hint?: string;
  startsGroup?: { label: string; end?: string; hint?: string };
}

const LOOKS = {
  pill: "h-7 max-w-[240px] shrink-0 rounded-full pl-3 pr-2",
  field: "h-8 w-full rounded-field pl-2.5 pr-2",
  card: `w-full rounded-field ${fieldSize("card")} tabular-nums bg-field aria-invalid:bg-danger-wash forced-colors:border`,
  bare: "",
} as const;
const TOUCH_LOOKS: Record<keyof typeof LOOKS, string> = {
  pill: "touch:h-9 max-sm:text-lead touch:before:absolute touch:before:inset-x-0 touch:before:-inset-y-1 touch:before:content-['']",
  field: `touch:h-11 max-sm:text-base drawer:rounded-[12px] ${FIELD_IN_A_DRAWER}`,
  card: "phone-typing:text-base",
  bare: "",
};
const FILLED = "relative bg-fill hover:bg-fill-hover aria-expanded:bg-fill-hover not-forced-colors:outline-none disabled:opacity-50";

const TYPED_WHILE_CLOSED = "list-navigation";

const canPhoneDrawIt = (options: readonly DropdownOption[]) => options.every((option) => typeof option.label === "string" && !option.preview && !option.note && !option.hint && !option.startsGroup);
const wordsOf = (option: DropdownOption) => (typeof option.label === "string" ? option.label : option.value);

function OptionFace({ option, chosen }: { option: DropdownOption; chosen: boolean }) {
  return (
    <>
      {option.preview && <span data-select-preview="" className="flex shrink-0 items-center">{option.preview}</span>}
      <span className="min-w-0 flex-1">
        <span className="block truncate">{option.label}</span>
        {option.hint && <span data-select-hint="" className="block text-pretty text-ink-secondary">{option.hint}</span>}
      </span>
      {option.note && <span className="shrink-0 text-small text-ink-tertiary">{option.note}</span>}
      <span className="flex size-3 shrink-0">{chosen && <Icon name="check" size={12} />}</span>
    </>
  );
}

function GroupHeading({ label, end, hint, first, above }: { label: string; end?: string; hint?: string; first: boolean; above: number }) {
  return (
    <div role="presentation" data-select-heading="" style={{ zIndex: above }}
      className={cn("-mx-1.5 flex min-h-7 shrink-0 items-center justify-between gap-4 bg-(--popup-surface) px-3.5 text-small text-ink-tertiary", !first && "sticky -bottom-1.5 shadow-[0_-0.5px_0_var(--color-edge)]")}>
      <span>
        <span className="block">{label}</span>
        {hint && <span className="block pb-1">{hint}</span>}
      </span>
      {end && <span className="tabular-nums">{end}</span>}
    </div>
  );
}

interface DropdownSearch {
  query: string;
  onQuery: (query: string) => void;
  label: string;
  loading: boolean;
  empty: ReactNode;
}

function SearchField({ label, loading }: DropdownSearch) {
  return (
    <div className="shrink-0 p-1.5">
      <div className="flex h-8 items-center gap-2 rounded-field border border-transparent bg-inset px-2.5 focus-within:border-focus">
        {loading ? <span className="flex text-ink-secondary"><Spinner size="note" /></span> : <Icon name="search" size={13} className="shrink-0 text-ink-secondary" />}
        <SelectInput enterKeyHint="search" placeholder={label} aria-label={label} spellCheck={false}
          className="min-w-0 flex-1 bg-transparent text-label text-ink outline-none placeholder:text-ink-secondary" />
      </div>
    </div>
  );
}

export interface DropdownProps<V extends string> {
  label?: string;
  value: V | "";
  options: readonly DropdownOption<V>[];
  onValueChange: (value: V) => void;
  placeholder?: string;
  look?: keyof typeof LOOKS;
  disabled?: boolean;
  reportsSamePick?: boolean;
  unlistedLabel?: string;
  waitingFor?: string;
  search?: DropdownSearch;
  start?: ReactNode;
  onClear?: () => void;
  opensAt?: () => V | undefined;
  focusAfterPick?: () => HTMLElement | null;
  required?: boolean;
  title?: string;
  className?: string;
  listClassName?: string;
  id?: string;
  "aria-describedby"?: string;
  "aria-invalid"?: boolean;
  [hook: `data-${string}`]: string | undefined;
}

export function Dropdown<V extends string>({ label, value, options, onValueChange, placeholder, look = "pill", disabled, reportsSamePick, unlistedLabel, waitingFor, search, start, onClear, opensAt, focusAfterPick, required, title, className, listClassName, ...rest }: DropdownProps<V>) {
  const [open, setOpen] = useOpenWhileOn();
  useClosesOnBack(open, () => setOpen(false));
  const home = usePopupHome();
  const [isDrawn, setDrawn] = useState(open);
  if (open && !isDrawn) setDrawn(true);
  const trigger = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const hasPicked = useRef(false);
  const chosen = options.find((option) => option.value === value);
  const plain = !search && !opensAt && canPhoneDrawIt(options);

  const pick = (next: unknown) => {
    const option = options.find((one) => one.value === next);
    if (!option || option.disabled || (!reportsSamePick && option.value === value)) return;
    hasPicked.current = true;
    onValueChange(option.value);
  };
  const phoneOptions = options.map((option) => ({ key: option.value, label: wordsOf(option), disabled: option.disabled }));
  const drawnByPhone = useSystemControl(trigger, plain && look !== "card" ? { kind: "popup", title: String(chosen?.label ?? unlistedLabel ?? placeholder ?? value), value, options: phoneOptions, disabled, label } : null, pick);

  const show = () => {
    const phoneMenu = plain ? systemMenu() : null;
    if (phoneMenu && trigger.current) {
      void phoneMenu(trigger.current.getBoundingClientRect(), phoneOptions.map((option) => ({ ...option, checked: option.key === value }))).then(pick);
      return;
    }
    hasPicked.current = false;
    setOpen(true);
  };
  const change = (next: boolean, details: { reason: string; cancel: () => void }) => {
    if (!next) {
      if (details.reason === "escape-key" && search?.query) {
        details.cancel();
        search.onQuery("");
      } else setOpen(false);
    } else if (drawnByPhone) void triggerSystemControl(trigger.current).then((shown) => { if (!shown) show(); });
    else show();
  };

  const rowToOpenAt = () => {
    const at = options.findIndex((option) => option.value === (chosen?.value ?? opensAt?.()));
    const row = list.current?.querySelectorAll<HTMLElement>("[role=option]")[at];
    if (list.current && row) list.current.scrollTop = row.offsetTop - (list.current.clientHeight - row.offsetHeight) / 2;
    return row ?? null;
  };
  const drawRows = () => options.map((option, at) => (
    <Fragment key={option.value}>
      {option.startsGroup && <GroupHeading {...option.startsGroup} first={at === 0} above={options.length - at} />}
      <SelectItem value={option.value as string} label={wordsOf(option)} disabled={option.disabled} title={option.title} className={cn(popupRow(true), "touch:min-h-11 phone-typing:text-base data-disabled:opacity-50", option.value === value && "touch:bg-menu-hover")}>
        <OptionFace option={option} chosen={option.value === value} />
      </SelectItem>
    </Fragment>
  ));

  const field = (
    <SelectTrigger
      {...rest}
      ref={trigger}
      aria-label={label}
      aria-hidden={drawnByPhone || undefined}
      tabIndex={drawnByPhone ? -1 : undefined}
      data-dropdown=""
      title={title}
      className={cn(
        "group inline-flex min-w-0 cursor-pointer items-center gap-1.5 text-label text-ink transition-colors duration-100 disabled:cursor-default",
        look !== "bare" && FILLED, LOOKS[look], look === "pill" && chosen?.preview && "pl-2", !drawnByPhone && TOUCH_LOOKS[look], className,
        drawnByPhone && "h-auto min-h-6 max-w-[200px] rounded-none bg-transparent p-0 text-[17px] leading-[22px] opacity-0",
      )}
    >
      {start && <span className="flex shrink-0 text-ink-secondary">{start}</span>}
      {chosen?.preview && <span data-select-preview="" className={cn("flex shrink-0 items-center", look === "pill" && "size-4 justify-center")}>{chosen.preview}</span>}
      <span className={cn("min-w-0 flex-1 truncate text-start", !chosen && !unlistedLabel && !waitingFor && placeholder && (look === "card" ? "text-ink-tertiary" : "text-ink-secondary"))}>{waitingFor ?? chosen?.label ?? unlistedLabel ?? placeholder ?? value}</span>
      {onClear && <span aria-hidden="true" className="w-7 shrink-0" />}
      {waitingFor !== undefined ? <span className="flex text-ink-secondary"><Spinner size="note" /></span> : <Icon name="chevron-down" size={drawnByPhone ? 16 : 10} className="shrink-0 text-ink-secondary transition-[rotate] duration-150 ease-out group-aria-expanded:rotate-180 motion-reduce:transition-none" />}
    </SelectTrigger>
  );

  return (
    <Select
      items={options.map((option) => ({ value: option.value as string, label: wordsOf(option), disabled: option.disabled }))}
      value={reportsSamePick ? null : value as string}
      open={open}
      onOpenChange={change}
      onOpenChangeComplete={(isOpen) => { if (!isOpen) setDrawn(false); }}
      modal="pointer"
      disabled={disabled || waitingFor !== undefined}
      required={required}
      {...(search && { query: search.query, onQueryChange: search.onQuery, filter: false, status: search.loading ? "loading" as const : "idle" as const })}
      onValueChange={(next, { reason }) => { if (reason !== TYPED_WHILE_CLOSED) pick(next); }}
    >
      {onClear ? (
        <span className="relative flex w-full min-w-0 items-center">
          {field}
          {value && !disabled && <ClearField label={label} onClear={() => { onClear(); trigger.current?.focus(); }} className="end-7" />}
        </span>
      ) : field}
      <SelectContent container={home} align="end" sideOffset={4} collisionPadding={POPUP_EDGE} data-dropdown-list="" initialFocus={opensAt && rowToOpenAt} finalFocus={focusAfterPick && (() => (hasPicked.current && focusAfterPick()) || trigger.current)} onKeyDown={keepEscapeInside}
        className={cn("tako-popup flex w-max min-w-[max(200px,var(--anchor-width))] max-w-[min(320px,calc(100vw-16px))] flex-col max-h-[min(360px,var(--available-height))]", look === "card" && "tabular-nums", listClassName)}>
        {search && <SearchField {...search} />}
        {search && <SelectEmpty className="not-empty:px-3 not-empty:pb-6 not-empty:pt-4 text-center text-label text-ink">{search.empty}</SelectEmpty>}
        <SelectList ref={list} className={cn(LIST, search && "pt-0")}>{isDrawn ? drawRows() : null}</SelectList>
      </SelectContent>
    </Select>
  );
}
