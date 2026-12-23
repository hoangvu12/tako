import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "@/lib/cn";
import { sideWidth } from "@/lib/column-widths";
import { PHONE_LAYOUT, useMediaQuery } from "@/lib/use-media-query";
import { useStore } from "@/state/store";
import type { SideSize } from "@/state/right-side";
import { glideColumns, SIDE_COLUMN } from "./column-glide";
import { PanelResizeEdge } from "./PanelResizeEdge";

function keepBox(column: HTMLElement | null): void {
  if (!column) return;
  const { top, width, height } = column.getBoundingClientRect();
  Object.assign(column.style, { top: `${top}px`, width: `${width}px`, height: `${height}px` });
}

function releaseBox(column: HTMLElement | null): void {
  if (column) Object.assign(column.style, { top: "", width: "", height: "" });
}

interface Shape { open: boolean; size: SideSize; coversChat?: boolean }

/** A column at the window's right edge. It glides when it opens, closes, changes size or covers the chat; for another
 * `owner` it is simply there. */
export function SideColumn({ owner, open, size, width, coversChat = false, children }: Shape & { owner: string; width: number | null; children: ReactNode }) {
  const { dispatch } = useStore();
  const phoneWidth = useMediaQuery(PHONE_LAYOUT);
  const place = useRef<HTMLDivElement>(null);
  const column = useRef<HTMLDivElement>(null);
  const [laid, setLaid] = useState({ owner, open, size, coversChat });
  const [leaving, setLeaving] = useState(false);
  const wanted = useRef<Shape>({ open, size, coversChat });
  wanted.current = { open, size, coversChat };
  const last = useRef(children);
  if (open) last.current = children;
  const settled = laid.open === open && laid.size === size && laid.coversChat === coversChat;
  if (laid.owner !== owner) {
    setLaid({ owner, open, size, coversChat });
    setLeaving(false);
  }
  useLayoutEffect(() => {
    if (settled) return;
    // before the next paint, but outside this commit, which React can't be made to flush another one in
    queueMicrotask(() => {
      if (wanted.current.open !== open || wanted.current.size !== size || wanted.current.coversChat !== coversChat) return;
      glideColumns(() => {
        if (!open) keepBox(column.current);
        setLaid({ owner, open, size, coversChat });
        setLeaving(!open);
      }, { onceAllRest: () => { if (!wanted.current.open) setLeaving(false); } });
    });
  }, [settled, owner, open, size, coversChat]);
  useLayoutEffect(() => {
    if (laid.open) releaseBox(column.current);
  }, [laid]);
  if (!open && !laid.open && !leaving) return null;
  const covers = laid.coversChat || phoneWidth;
  return (
    <div ref={place} className="flex h-full shrink-0" style={{ width: laid.open && !phoneWidth ? `var(--side-w, ${sideWidth(laid.size, width)})` : 0 }}>
      <div
        ref={column}
        {...{ [SIDE_COLUMN]: "" }}
        data-panel-slot={open ? "open" : "closing"}
        inert={!open}
        className={cn("z-[35] flex", !laid.open ? "fixed inset-y-0 left-full" : covers ? "absolute inset-0" : "relative h-full w-full")}
      >
        {last.current}
        {!covers && laid.open && (
          <PanelResizeEdge
            column={column}
            onResize={(next) => place.current?.style.setProperty("--side-w", sideWidth(size, next))}
            onResized={(next) => {
              place.current?.style.removeProperty("--side-w");
              dispatch({ type: "resizeSide", size, width: next });
            }}
          />
        )}
      </div>
    </div>
  );
}
