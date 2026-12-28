import type { ComponentProps, ReactNode } from "react";
import { ChevronRight } from "@/icons";
import { cn } from "@/lib/cn";
import { Photo } from "./Photo";
import { HAIRLINE, TILE_SURFACE } from "./Shell";
import { Pressable } from "@/components/atoms/Pressable";

const ROW = "relative flex w-full min-w-0 items-center px-4 text-start before:absolute before:inset-x-1.5 before:inset-y-0 before:rounded-[calc(var(--radius-tile)-6px)] before:transition-colors before:duration-fast hover:before:bg-fill";

export function List({ label, lastRow, children }: { label: string; lastRow?: ReactNode; children: ReactNode }) {
  return (
    <div className={cn("@container w-full max-w-[440px] overflow-hidden rounded-tile pt-1", TILE_SURFACE, !lastRow && "pb-1")}>
      <ul role="list" aria-label={label} className={cn(!lastRow && "[&>li:last-child>button]:after:hidden")}>{children}</ul>
      {lastRow}
    </div>
  );
}

export function RowPhoto({ className, ...photo }: Pick<ComponentProps<typeof Photo>, "src" | "fit" | "missing" | "className">) {
  return <Photo {...photo} className={cn("size-10 rounded-square", HAIRLINE, className)} />;
}

export function ListRow({ onOpen, picture, title, line, children }: { onOpen: () => void; picture: ReactNode; title: string; line?: string; children?: ReactNode }) {
  return (
    <li>
      <Pressable onClick={onOpen} className={cn(ROW, "h-16 gap-2.5 after:absolute after:bottom-0 after:end-4 after:start-[66px] after:h-px after:bg-field")}>
        <span className="relative shrink-0">{picture}</span>
        <span className="relative flex min-w-10 flex-1 flex-col gap-px">
          <span dir="auto" title={title} className="truncate text-body font-medium">{title}</span>
          {line && <span dir="auto" className="truncate text-label text-ink-secondary">{line}</span>}
        </span>
        <span className="relative flex min-w-0 items-center gap-1.5 text-body font-medium">
          {children}<ChevronRight size={16} aria-hidden="true" className="shrink-0 text-ink-tertiary" />
        </span>
      </Pressable>
    </li>
  );
}

export function MoreRow({ label, onOpen }: { label: string; onOpen: () => void }) {
  return (
    <Pressable onClick={onOpen} className={cn(ROW, "h-[52px] justify-between gap-2.5 text-body font-medium")}>
      <span className="relative truncate">{label}</span>
      <ChevronRight size={16} aria-hidden="true" className="relative shrink-0 text-ink-tertiary" />
    </Pressable>
  );
}
