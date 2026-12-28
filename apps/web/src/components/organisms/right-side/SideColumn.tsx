import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { cn } from "@/lib/cn";
import { sideWidth } from "@/lib/column-widths";
import { PHONE_LAYOUT, useMediaQuery } from "@/lib/use-media-query";
import { useStore } from "@/state/store";
import { glideColumns, SIDE_COLUMN } from "@/components/organisms/app-frame/column-glide";
import { PanelResizeEdge } from "@/components/organisms/app-frame/PanelResizeEdge";

function keepBox(column: HTMLElement | null): void {
  if (!column) return;
  const { top, width, height } = column.getBoundingClientRect();
  Object.assign(column.style, { top: `${top}px`, width: `${width}px`, height: `${height}px` });
}

function releaseBox(column: HTMLElement | null): void {
  if (column) Object.assign(column.style, { top: "", width: "", height: "" });
}

interface Shape { open: boolean; coversChat?: boolean }

export function SideColumn({ glidesWithin, open, width, coversChat = false, children }: Shape & { glidesWithin: string; width: number | null; children: ReactNode }) {
  const { dispatch } = useStore();
  const phoneWidth = useMediaQuery(PHONE_LAYOUT);
  const place = useRef<HTMLDivElement>(null);
  const column = useRef<HTMLDivElement>(null);
  const [laid, setLaid] = useState({ glidesWithin, open, coversChat });
  const [leaving, setLeaving] = useState(false);
  const wanted = useRef<Shape>({ open, coversChat });
  wanted.current = { open, coversChat };
  const last = useRef(children);
  if (open) last.current = children;
  const settled = laid.open === open && laid.coversChat === coversChat;
  if (laid.glidesWithin !== glidesWithin) {
    setLaid({ glidesWithin, open, coversChat });
    setLeaving(false);
  }
  useLayoutEffect(() => {
    if (settled) return;
    // before the next paint, but outside this commit, which React can't be made to flush another one in
    queueMicrotask(() => {
      if (wanted.current.open !== open || wanted.current.coversChat !== coversChat) return;
      glideColumns(() => {
        if (!open) keepBox(column.current);
        setLaid({ glidesWithin, open, coversChat });
        setLeaving(!open);
      }, { onceAllRest: () => { if (!wanted.current.open) setLeaving(false); } });
    });
  }, [settled, glidesWithin, open, coversChat]);
  useLayoutEffect(() => {
    if (laid.open) releaseBox(column.current);
  }, [laid]);
  if (!open && !laid.open && !leaving) return null;
  const covers = laid.coversChat || phoneWidth;
  return (
    <div ref={place} className="flex h-full shrink-0" style={{ width: laid.open && !phoneWidth ? `var(--side-w, ${sideWidth(width)})` : 0 }}>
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
            onResize={(next) => place.current?.style.setProperty("--side-w", sideWidth(next))}
            onResized={(next) => {
              flushSync(() => dispatch({ type: "resizeSide", width: next }));
              place.current?.style.removeProperty("--side-w");
            }}
          />
        )}
      </div>
    </div>
  );
}
