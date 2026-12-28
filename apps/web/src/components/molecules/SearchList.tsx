import { useEffect, useRef, type ComponentProps, type KeyboardEvent, type ReactNode } from "react";
import { Command, CommandInput, CommandItem, CommandList } from "@ui-sdk/react/command";
import { FIELD_WORDS } from "@/components/atoms/field-look";
import { cn } from "@/lib/cn";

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
  return <CommandInput autoFocus={autoFocus} aria-label={label} placeholder={label} onKeyDown={onKeyDown} className={cn("bg-transparent", FIELD_WORDS, className)} />;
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
