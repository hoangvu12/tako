import type { ReactNode } from "react";
import { ChevronRight } from "@/icons";
import { cn } from "@/lib/cn";
import { TILE_SURFACE } from "./Shell";

const PRESSABLE = "relative flex w-full min-w-0 cursor-pointer items-center px-4 text-start outline-none before:absolute before:inset-x-1.5 before:inset-y-0 before:rounded-[16px] before:transition-colors before:duration-[120ms] hover:before:bg-ink/[0.08]";

export function List({ label, lastRow, children }: { label: string; lastRow?: ReactNode; children: ReactNode }) {
  return (
    <div className={cn("@container w-full max-w-[440px] overflow-hidden rounded-[22px] pt-1", TILE_SURFACE, !lastRow && "pb-1")}>
      <ul role="list" aria-label={label} className={cn(!lastRow && "[&>li:last-child>button]:after:hidden")}>{children}</ul>
      {lastRow}
    </div>
  );
}

export function ListRow({ onOpen, picture, title, line, children }: { onOpen: () => void; picture: ReactNode; title: string; line?: string; children?: ReactNode }) {
  return (
    <li>
      <button type="button" onClick={onOpen} className={cn(PRESSABLE, "h-16 gap-2.5 after:absolute after:bottom-0 after:end-4 after:start-[66px] after:h-px after:bg-ink/[0.08]")}>
        <span className="relative shrink-0">{picture}</span>
        <span className="relative flex min-w-10 flex-1 flex-col gap-px">
          <span dir="auto" title={title} className="truncate text-[14px] font-medium leading-5">{title}</span>
          {line && <span dir="auto" className="truncate text-[13px] leading-[18px] text-ink-secondary">{line}</span>}
        </span>
        <span className="relative flex min-w-0 items-center gap-1.5 text-[14px] font-medium leading-5">
          {children}<ChevronRight size={16} aria-hidden="true" className="shrink-0 text-ink-tertiary" />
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
