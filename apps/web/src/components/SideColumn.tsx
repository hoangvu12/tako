import { useLayoutEffect, useRef, useState, type HTMLAttributes, type ReactNode } from "react";
import { cn } from "@/lib/cn";
import { glideColumns, SIDE_COLUMN } from "./column-glide";

const SIDEBAR_WIDTH = 280;
const CHAT_MIN_WIDTH = 520;
const PANEL_WIDTH = 320;

export const PANEL_DOCKS_AT = SIDEBAR_WIDTH + CHAT_MIN_WIDTH + PANEL_WIDTH;

export const PAST_THE_EDGE = "fixed inset-y-0 left-full";

export function keepBox(column: HTMLElement | null): void {
  if (!column) return;
  const { top, width, height } = column.getBoundingClientRect();
  Object.assign(column.style, { top: `${top}px`, width: `${width}px`, height: `${height}px` });
}

export function releaseBox(column: HTMLElement | null): void {
  if (column) Object.assign(column.style, { top: "", width: "", height: "" });
}

export function SideColumn({ open, coveredByCanvas, className, children, ...rest }: { open: boolean; coveredByCanvas: boolean; children: ReactNode } & HTMLAttributes<HTMLDivElement>) {
  const column = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState(open);
  const [mounted, setMounted] = useState(open);
  const wanted = useRef(open);
  wanted.current = open;
  const last = useRef(children);
  if (open) last.current = children;
  if (open && !mounted) setMounted(true);
  useLayoutEffect(() => {
    if (open === shown) return;
    // before the next paint, but outside this commit, which React can't be made to flush another one in
    queueMicrotask(() => {
      if (wanted.current !== open) return;
      glideColumns(() => {
        setShown(open);
        if (open) releaseBox(column.current);
        else keepBox(column.current);
      }, { onceAllRest: () => { if (!wanted.current) setMounted(false); } });
    });
  }, [open, shown]);
  if (!mounted) return null;
  return (
    <div
      ref={column}
      {...{ [SIDE_COLUMN]: "" }}
      inert={!open || coveredByCanvas}
      className={cn("z-10 flex h-full shrink-0 max-md:contents", !shown ? PAST_THE_EDGE : coveredByCanvas ? "absolute inset-y-0 right-0" : "relative", className)}
      {...rest}
    >
      {last.current}
    </div>
  );
}
