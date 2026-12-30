import { useEffect, useRef, type ComponentProps, type KeyboardEvent, type ReactNode } from "react";
import { Command, CommandGroup, CommandGroupLabel, CommandInput, CommandItem, CommandList } from "@ui-sdk/react/command";
import { FIELD_WORDS } from "@/components/atoms/field-look";
import { Kbd } from "@/components/atoms/Kbd";
import { Pressable } from "@/components/atoms/Pressable";
import { ArrowLeft, ChevronRight, Search } from "@/icons";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { isMacPlatform } from "@/lib/keyboard-shortcuts";
import { FADED_WHERE_IT_GOES_ON, useSidewaysFade } from "@/lib/sideways-fade";
import { groupHeadCls } from "./RowGroup";

export function SearchList({ query, onQueryChange, marked, onMark, onPick, onEscape, children }: {
  query: string;
  onQueryChange: (query: string) => void;
  marked: string | null;
  onMark: (value: string) => void;
  onPick: (value: string) => void;
  onEscape: () => void;
  children: ReactNode;
}) {
  return (
    <Command
      filter={false}
      loop
      announcement={() => null}
      query={query}
      onQueryChange={(next, { reason }) => (reason === "escape-key" ? onEscape() : onQueryChange(next))}
      value={marked}
      onValueChange={(value, { reason }) => {
        const isMovedByPerson = reason === "list-navigation" || reason === "item-hover";
        if (isMovedByPerson && value !== null) onMark(value);
      }}
      onAction={(value) => { onPick(value); }}
      className="flex min-h-0 flex-1 flex-col"
    >
      {children}
    </Command>
  );
}

export function SearchListField({ label, autoFocus, onKeyDown, className }: { label: string; autoFocus?: boolean; onKeyDown?: (event: KeyboardEvent<HTMLInputElement>) => void; className?: string }) {
  return <CommandInput autoFocus={autoFocus} enterKeyHint="search" aria-label={label} placeholder={label} onKeyDown={onKeyDown} className={cn("bg-transparent", FIELD_WORDS, className)} />;
}

export interface SearchStep { name: string; label: string; onLeave(): void }

export function SearchListBar({ label, steps, autoFocus, onKeyDown }: { label: string; steps: readonly SearchStep[]; autoFocus?: boolean; onKeyDown?: (event: KeyboardEvent<HTMLInputElement>) => void }) {
  return (
    <div className="flex h-[46px] shrink-0 items-center gap-2 border-b-[0.5px] border-edge pe-3 ps-3 max-sm:sticky max-sm:top-0 max-sm:z-1 max-sm:block max-sm:h-auto max-sm:border-0 max-sm:bg-(--window-page) max-sm:p-0 max-sm:pb-1">
      <div className="contents max-sm:flex max-sm:h-12 max-sm:items-center max-sm:gap-3 max-sm:rounded-field max-sm:bg-fill max-sm:px-4">
        <span aria-hidden="true" className="order-1 flex size-6 shrink-0 items-center justify-center text-ink-secondary max-sm:size-5"><Search size={16} /></span>
        <SearchListField autoFocus={autoFocus} label={label} onKeyDown={onKeyDown} className="order-3 min-w-40 flex-1 text-body max-sm:min-w-0" />
      </div>
      {steps.length > 0 && <SearchSteps steps={steps} />}
    </div>
  );
}

function SearchSteps({ steps }: { steps: readonly SearchStep[] }) {
  const { strip, goesOn } = useSidewaysFade();
  useEffect(() => {
    strip.current?.lastElementChild?.scrollIntoView({ block: "nearest", inline: "end" });
  }, [steps.length, strip]);
  return (
    <div ref={strip} {...goesOn} className={cn("order-2 flex min-w-0 shrink items-center gap-1 overflow-x-auto [scrollbar-width:none] max-sm:gap-1.5 sm:touch:py-1 max-sm:py-2", FADED_WHERE_IT_GOES_ON)}>
      {steps.map(({ name, label, onLeave }, at) => (
        <Pressable key={at} title={name} aria-label={label} onClick={onLeave}
          className="relative flex h-6 max-w-40 shrink-0 items-center gap-1 rounded-square bg-fill px-2 text-label font-medium text-ink hover:bg-fill-hover touch:h-9 max-sm:h-9 max-sm:min-w-11 max-sm:gap-1.5 max-sm:rounded-field max-sm:px-3 max-sm:text-lead touch:before:absolute touch:before:-inset-y-1 touch:before:inset-x-0">
          <ArrowLeft size={10} aria-hidden="true" className="shrink-0 text-ink-secondary rtl:-scale-x-100" />
          <span className="truncate">{name}</span>
        </Pressable>
      ))}
    </div>
  );
}

export function SearchListGroups({ label, children }: { label: string; children: ReactNode }) {
  return (
    <CommandList aria-label={label} className="scroll-fade-list min-h-0 flex-1 scroll-py-2 overflow-y-auto p-1 max-sm:flex-none max-sm:overflow-visible max-sm:p-0 max-sm:[mask-image:none]">
      {children}
    </CommandList>
  );
}

export function SearchListGroup({ label, count, children }: { label?: string; count?: number; children: ReactNode }) {
  return (
    <CommandGroup className="max-sm:pt-4">
      {label && (
        <div className="flex items-center justify-between px-2 pb-1 pt-2 max-sm:px-3.5 max-sm:pb-1.5 max-sm:pt-0">
          <CommandGroupLabel className={groupHeadCls}>{label}</CommandGroupLabel>
          {count !== undefined && <span aria-hidden="true" className={cn(groupHeadCls, "tabular-nums")}>{count}</span>}
        </div>
      )}
      <div className="flex flex-col max-sm:gap-0.5">{children}</div>
    </CommandGroup>
  );
}

function Key({ keys, words }: { keys: readonly string[]; words: string }) {
  return <span className="flex items-center gap-1.5"><span className="flex gap-1">{keys.map((name) => <Kbd key={name} keys={name} />)}</span>{words}</span>;
}

export function SearchListKeys({ enter, escape }: { enter?: string; escape: string }) {
  return (
    <div className="flex h-9 shrink-0 items-center gap-3 border-t-[0.5px] border-edge px-3 text-small text-ink-secondary touch:hidden max-sm:hidden">
      {enter && <Key keys={[isMacPlatform() ? "Return" : "Enter"]} words={enter} />}
      <span className="ms-auto">{enter && <Key keys={[t("searchList.up"), t("searchList.down")]} words={t("searchList.navigate")} />}</span>
      <Key keys={["Esc"]} words={escape} />
    </div>
  );
}

export function SearchListRows({ label, lateRows, children }: { label: string; lateRows?: readonly unknown[]; children: ReactNode }) {
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    list.current?.querySelector("[data-highlighted]")?.scrollIntoView({ block: "nearest" });
  }, [lateRows]);
  return (
    <CommandList ref={list} aria-label={label} className="scroll-fade-list min-h-0 flex-1 scroll-py-2 overflow-y-auto">
      <div className="flex flex-col gap-0.5 p-2">{children}</div>
    </CommandList>
  );
}

const DENSE_ROW = "group flex h-10 shrink-0 cursor-pointer items-center gap-2.5 rounded-square pl-2 pr-2.5 text-start text-label text-ink data-highlighted:bg-ink/8 data-disabled:cursor-default"
  + " max-sm:h-auto max-sm:min-h-13 max-sm:gap-3 max-sm:rounded-[4px] max-sm:bg-menu max-sm:px-3.5 max-sm:py-1.5 max-sm:data-highlighted:bg-menu max-sm:text-[16px] max-sm:leading-[21px] max-sm:active:bg-fill-hover max-sm:first:rounded-t-[16px] max-sm:last:rounded-b-[16px]";

export function SearchListDenseRow({ value, icon, title, where, end, opens = false, disabled }: {
  value: string;
  icon: ReactNode;
  title: ReactNode;
  where?: { short: string; whole: string };
  end?: ReactNode;
  opens?: boolean;
  disabled?: boolean;
}) {
  return (
    <CommandItem value={value} disabled={disabled} className={DENSE_ROW}>
      <span aria-hidden="true" className="flex size-6 shrink-0 items-center justify-center rounded-lg bg-ink/6 text-ink-secondary max-sm:size-7">{icon}</span>
      <span className="flex min-w-0 flex-1 items-center gap-6 max-sm:flex-col max-sm:items-start max-sm:gap-0">
        <span className={cn("truncate max-sm:max-w-full", where && "max-w-[60%] shrink-0")}>{title}</span>
        {where && <span title={where.whole} className="ms-auto truncate text-ink-secondary max-sm:ms-0 max-sm:max-w-full max-sm:text-body">{where.short}</span>}
      </span>
      {end && <span className="flex shrink-0 items-center text-ink-secondary">{end}</span>}
      {opens && <ChevronRight size={14} aria-hidden="true" className="shrink-0 text-ink-tertiary rtl:-scale-x-100" />}
    </CommandItem>
  );
}

export function SearchListRow({ value, leading, title, detail, trailing, kind, ...row }: Omit<ComponentProps<typeof CommandItem>, "title" | "className" | "children"> & {
  value: string;
  leading: ReactNode;
  title: ReactNode;
  detail?: ReactNode;
  trailing?: ReactNode;
  kind: string;
}) {
  return (
    <CommandItem {...row} value={value} className="flex h-[49px] shrink-0 cursor-pointer items-center gap-2.5 rounded-square py-1.5 pl-2 pr-2.5 text-start text-label text-ink data-highlighted:bg-ink/8">
      <span className="flex size-6 shrink-0 items-center justify-center">{leading}</span>
      <span className="flex min-w-0 flex-1 flex-col justify-center gap-px tracking-[-0.08px]">
        <span className="flex min-w-0 items-center gap-1.5"><span className="truncate">{title}</span></span>
        {detail ? <span className="truncate text-ink-secondary">{detail}</span> : null}
      </span>
      {trailing}
      <span className="sr-only">{kind}</span>
    </CommandItem>
  );
}
