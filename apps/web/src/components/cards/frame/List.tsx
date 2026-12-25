import type { ReactNode } from "react";
import { ChevronRight } from "@/icons";
import { cn } from "@/lib/cn";
import { TILE_SURFACE } from "./Shell";

const PRESSABLE = "relative flex w-full min-w-0 cursor-pointer items-center px-4 text-start outline-none before:absolute before:inset-x-1.5 before:inset-y-0 before:rounded-[16px] before:transition-colors before:duration-[120ms] hover:before:bg-ink/[0.08] focus-visible:before:ring-2 focus-visible:before:ring-inset focus-visible:before:ring-focus";

/** Rows in one box, with `more` as its last row. */
export function List({ label, more, children }: { label: string; more?: ReactNode; children: ReactNode }) {
  return (
    <div className={cn("w-full max-w-[440px] overflow-hidden rounded-[22px] pt-1", TILE_SURFACE, !more && "pb-1")}>
      <ul role="list" aria-label={label} className={cn(!more && "[&>li:last-child>button]:after:hidden")}>{children}</ul>
      {more}
    </div>
  );
}

export function ListRow({ onOpen, picture, title, line, children }: { onOpen: () => void; picture: ReactNode; title: string; line?: string; children?: ReactNode }) {
  return (
    <li>
      <button type="button" onClick={onOpen} className={cn(PRESSABLE, "h-16 gap-2.5 after:absolute after:bottom-0 after:end-4 after:start-[66px] after:h-px after:bg-ink/[0.08]")}>
        <span className="relative shrink-0">{picture}</span>
        <span className="relative flex min-w-0 flex-1 flex-col gap-px">
          <span dir="auto" title={title} className="truncate text-[14px] font-medium leading-5">{title}</span>
          {line && <span dir="auto" className="truncate text-[13px] leading-[18px] text-ink-secondary">{line}</span>}
        </span>
        <span className="relative flex shrink-0 items-center gap-1.5 text-[14px] font-medium leading-5">
          {children}<ChevronRight size={16} aria-hidden="true" className="text-ink-tertiary" />
        </span>
      </button>
    </li>
  );
}

export function MoreRow({ label, onOpen }: { label: string; onOpen: () => void }) {
  return (
    <button type="button" onClick={onOpen} className={cn(PRESSABLE, "h-[52px] justify-between gap-2.5 text-[14px] font-medium leading-5")}>
      <span className="relative truncate">{label}</span>
      <ChevronRight size={16} aria-hidden="true" className="relative shrink-0 text-ink-tertiary" />
    </button>
  );
}
